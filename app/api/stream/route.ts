import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Trusted upstream CDN hosts. We refuse to proxy anything else.
const ALLOWED_HOSTS = [
  "hakunaymatata.com",
  "aoneroom.com",
];

function isAllowedHost(url: URL): boolean {
  return ALLOWED_HOSTS.some(
    (h) => url.hostname === h || url.hostname.endsWith("." + h)
  );
}

/**
 * Streaming proxy for video resources.
 *
 * The upstream CDN gates requests by `Referer: https://moviebox.ph/` (or
 * `https://netfilm.world/`). Browsers cannot be coerced into sending that
 * Referer from a different origin, so we proxy the bytes through our own
 * server, attaching the required Referer header.
 *
 * Supports HTTP Range requests so the <video> element can seek.
 */
function sanitizeDownloadFilename(raw: string | null): string {
  const cleaned = (raw || "cinestream-video.mp4")
    .replace(/[\r\n\0-\x1f\x7f]/g, "")
    .replace(/[/\\:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const withoutExt = cleaned.replace(/\.mp4$/i, "").replace(/^[.\s]+|[.\s]+$/g, "");
  const safeBase = (withoutExt || "cinestream-video")
    .replace(/\s+/g, "_")
    .replace(/[^a-zA-Z0-9._-]/g, "")
    .slice(0, 100);
  return `${safeBase || "cinestream-video"}.mp4`;
}

export async function GET(req: NextRequest) {
  const urlParam = req.nextUrl.searchParams.get("url");
  if (!urlParam) {
    return new Response("Missing url", { status: 400 });
  }
  const isDownload = req.nextUrl.searchParams.get("download") === "1";
  const downloadFilename = isDownload
    ? sanitizeDownloadFilename(req.nextUrl.searchParams.get("filename"))
    : "";

  let upstream: URL;
  try {
    upstream = new URL(urlParam);
  } catch {
    return new Response("Invalid url", { status: 400 });
  }

  if (!isAllowedHost(upstream)) {
    return new Response("Forbidden host", { status: 403 });
  }

  const baseHeaders: HeadersInit = {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    Accept: "*/*",
  };
  const range = req.headers.get("range");
  if (range) {
    baseHeaders["Range"] = range;
  }

  // The CDN (hakunaymatata.com) accepts Referer: https://netfilm.world/
  // and currently returns HTTP 429 for Referer: https://moviebox.ph/.
  const refererOrigins = [
    "https://netfilm.world",
    "https://moviebox.ph",
  ];

  let upstreamRes: Response | null = null;
  let lastError: Error | null = null;

  for (const origin of refererOrigins) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 25000);
      upstreamRes = await fetch(upstream.toString(), {
        headers: {
          ...baseHeaders,
          Referer: `${origin}/`,
          Origin: origin,
        },
        cache: "no-store",
        redirect: "follow",
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (upstreamRes.ok || upstreamRes.status === 206) {
        break;
      }
    } catch (e) {
      lastError = e as Error;
      upstreamRes = null;
    }
  }

  if (!upstreamRes) {
    const msg =
      lastError?.name === "AbortError"
        ? "Upstream fetch timed out after 25s"
        : `Upstream fetch failed: ${lastError?.message || "unknown error"}`;
    return new Response(msg, { status: 502 });
  }

  if (!upstreamRes.ok && upstreamRes.status !== 206) {
    return new Response(`Upstream ${upstreamRes.status}`, {
      status: upstreamRes.status,
    });
  }

  // Forward the relevant headers.
  const outHeaders = new Headers();
  const passThrough = [
    "content-type",
    "content-length",
    "content-range",
    "accept-ranges",
    "cache-control",
    "expires",
    "last-modified",
    "etag",
  ];
  for (const h of passThrough) {
    const v = upstreamRes.headers.get(h);
    if (v) outHeaders.set(h, v);
  }
  if (isDownload) {
    outHeaders.set("Content-Disposition", `attachment; filename="${downloadFilename}"`);
    outHeaders.set("X-Content-Type-Options", "nosniff");
    const ct = outHeaders.get("content-type")?.toLowerCase() || "";
    if (!ct || ct === "application/octet-stream") {
      outHeaders.set("content-type", "video/mp4");
    }
  }
  // Allow cross-origin video loading (the browser is same-origin to us,
  // but be permissive in case of CDN caching).
  outHeaders.set("Access-Control-Allow-Origin", "*");

  // Stream the body straight through.
  return new Response(upstreamRes.body, {
    status: upstreamRes.status,
    headers: outHeaders,
  });
}
