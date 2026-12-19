import { NextRequest, NextResponse } from "next/server";
import { parseSync, stringifySync } from "subtitle";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Trusted upstream CDN hosts for subtitle files (MovieBox + OpenSubtitles Stremio addon).
const ALLOWED_HOSTS = [
  "hakunaymatata.com",
  "aoneroom.com",
  "strem.io",
  "opensubtitles.org",
];

function isAllowedHost(url: URL): boolean {
  return ALLOWED_HOSTS.some(
    (h) => url.hostname === h || url.hostname.endsWith("." + h)
  );
}

// Simple in-memory VTT cache (10 min) so re-selecting or translating a subtitle is instant.
const vttCache = new Map<string, { at: number; vtt: string }>();
const VTT_CACHE_TTL_MS = 10 * 60 * 1000;

/**
 * Subtitle proxy with on-the-fly SRT -> WebVTT conversion.
 *
 * Handles UTF-8 BOM, CRLF normalization, fallback regex conversion, and
 * proper CORS/Content-Type headers so browser <track> elements always render.
 */
export async function GET(req: NextRequest) {
  const urlParam = req.nextUrl.searchParams.get("url");
  if (!urlParam) {
    return new Response("Missing url", { status: 400 });
  }

  let upstream: URL;
  try {
    upstream = new URL(urlParam);
  } catch {
    return new Response("Invalid url", { status: 400 });
  }

  if (!isAllowedHost(upstream)) {
    return new Response("Forbidden host", { status: 403 });
  }

  const cacheKey = upstream.toString();
  const cached = vttCache.get(cacheKey);
  if (cached && Date.now() - cached.at < VTT_CACHE_TTL_MS) {
    return new NextResponse(cached.vtt, {
      status: 200,
      headers: {
        "Content-Type": "text/vtt; charset=utf-8",
        "Cache-Control": "public, max-age=300",
        "Access-Control-Allow-Origin": "*",
      },
    });
  }

  const isMovieBox =
    upstream.hostname.endsWith("hakunaymatata.com") ||
    upstream.hostname.endsWith("aoneroom.com");

  const upstreamHeaders: HeadersInit = {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    Accept: "*/*",
    ...(isMovieBox
      ? {
          Referer: "https://moviebox.ph/",
          Origin: "https://moviebox.ph",
        }
      : {}),
  };

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(upstream.toString(), {
      headers: upstreamHeaders,
      cache: "no-store",
      redirect: "follow",
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    return new Response(`Upstream fetch failed: ${(e as Error).message}`, {
      status: 502,
    });
  }

  if (!upstreamRes.ok) {
    return new Response(`Upstream ${upstreamRes.status}`, {
      status: upstreamRes.status,
    });
  }

  const rawText = await upstreamRes.text();
  // Normalize BOM and CRLF line endings before parsing SRT/VTT
  const normalized = rawText.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  let vttText: string;
  if (normalized.trimStart().startsWith("WEBVTT")) {
    vttText = normalized;
  } else {
    try {
      const nodes = parseSync(normalized);
      vttText = stringifySync(nodes, { format: "WebVTT" });
    } catch {
      vttText =
        "WEBVTT\n\n" +
        normalized
          .replace(/^\d+\s*$/gm, "")
          .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2")
          .replace(/\n{3,}/g, "\n\n")
          .trim() +
        "\n";
    }
  }

  if (vttCache.size > 100) {
    const oldestKey = vttCache.keys().next().value;
    if (oldestKey) vttCache.delete(oldestKey);
  }
  vttCache.set(cacheKey, { at: Date.now(), vtt: vttText });

  return new NextResponse(vttText, {
    status: 200,
    headers: {
      "Content-Type": "text/vtt; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
