import { NextRequest } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * DASH segment proxy.
 *
 * Fetches a single MPD segment (init.m4s, chunk-stream*.m4s, or any
 * other asset referenced by the rewritten manifest) from the
 * MovieBox CDN with the X-MB-Token header.
 *
 * Why this exists:
 *   The browser cannot add the `X-MB-Token` header to a CDN request
 *   without triggering a CORS preflight, and the CDN returns 429 on
 *   OPTIONS — so the preflight fails and the actual GET never fires.
 *   Routing the segment through our own server sidesteps CORS
 *   entirely (same-origin to the browser) and lets us attach the
 *   X-MB-Token header server-side.
 *
 * Query params:
 *   url    - the upstream segment URL (must be on a trusted host)
 *   token  - the signCookie value to send as X-MB-Token
 *
 * Supports HTTP Range requests so Shaka Player can seek within a
 * segment if needed (mostly used for init segments).
 */
const ALLOWED_HOSTS = [
  "hakunaymatata.com",
  "aoneroom.com",
];

function isAllowedHost(url: URL): boolean {
  return ALLOWED_HOSTS.some(
    (h) => url.hostname === h || url.hostname.endsWith("." + h)
  );
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const urlParam = sp.get("url");
  const token = sp.get("token");

  if (!urlParam) return new Response("Missing url", { status: 400 });
  if (!token) return new Response("Missing token", { status: 400 });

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
    "X-MB-Token": token,
    Accept: "*/*",
  };
  // Forward Range so seeking within segments works.
  const range = req.headers.get("range");
  if (range) baseHeaders["Range"] = range;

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
      if (upstreamRes.status === 200 || upstreamRes.status === 206) {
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

  // 200 and 206 are both success — 206 is the partial-content response
  // for Range requests. Anything else is an error.
  if (upstreamRes.status !== 200 && upstreamRes.status !== 206) {
    return new Response(`Upstream ${upstreamRes.status}`, {
      status: upstreamRes.status,
    });
  }

  // Pass through the headers the player needs.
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
  // Same-origin to the browser, but be permissive for MSE.
  outHeaders.set("Access-Control-Allow-Origin", "*");

  // Stream the bytes straight through. Segments are typically small
  // (a few hundred KB to a few MB), but we still pass the body as a
  // ReadableStream so we don't buffer huge segments in memory.
  return new Response(upstreamRes.body, {
    status: upstreamRes.status,
    headers: outHeaders,
  });
}
