import { NextRequest, NextResponse } from "next/server";
import { getPlayInfo, isUnlockableDASH } from "@/lib/moviebox";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * DASH manifest proxy with on-the-fly URL rewriting.
 *
 * Reverse-engineering summary:
 *   The MovieBox `/play` endpoint returns a DASH stream object marked
 *   `vipLocked: true` for anonymous (free) users — but it ALSO returns
 *   a signed `signCookie` for that stream. The CDN
 *   (sbcdnw.hakunaymatata.com) accepts that cookie as either the
 *   `Cookie` header OR the `X-MB-Token` header (the header name is
 *   given in `signHeaderKey`), and serves the MPD + all segments under
 *   the cookie's `urlprefix` scope.
 *
 *   We can't add `X-MB-Token` from a browser (it triggers a CORS
 *   preflight and the CDN returns 429 on OPTIONS), so we proxy the
 *   manifest and every segment through our own server. The browser
 *   loads segments via `/api/dash-segment?token=...&url=...`, and we
 *   forward the request to the CDN with the proper X-MB-Token header.
 *
 * Query params:
 *   subjectId   - upstream subject id
 *   detailPath  - upstream detail path (e.g. "squid-game-4CyZm1LfdG3")
 *   se          - season number (0 for movies)
 *   ep          - episode number (0 for movies)
 *
 * Returns:
 *   200 OK with the rewritten MPD (Content-Type: application/dash+xml).
 *   404 if the play response has no unlockable DASH stream.
 *   502 if the upstream CDN can't be reached or refuses the cookie.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const subjectId = sp.get("subjectId");
  const detailPath = sp.get("detailPath");
  const se = Number(sp.get("se") ?? "0");
  const ep = Number(sp.get("ep") ?? "0");

  if (!subjectId || !detailPath) {
    return NextResponse.json(
      { code: 400, message: "subjectId and detailPath are required" },
      { status: 400 }
    );
  }

  // Fetch the play response and find the unlockable DASH stream.
  // We don't cache because the signCookie has a short TTL (~3-5 minutes).
  let play: { code: number; data?: { dash?: any[] } };
  try {
    play = await getPlayInfo(subjectId, detailPath, se, ep);
  } catch (e) {
    return NextResponse.json(
      { code: 502, message: `Play endpoint failed: ${(e as Error).message}` },
      { status: 502 }
    );
  }

  if (play.code !== 0 || !play.data?.dash) {
    return NextResponse.json(
      { code: 502, message: "Play response missing dash field" },
      { status: 502 }
    );
  }

  const dashStream = play.data.dash.find((d: any) => isUnlockableDASH(d));
  if (!dashStream) {
    return NextResponse.json(
      { code: 404, message: "No unlockable DASH stream for this title" },
      { status: 404 }
    );
  }

  // Fetch the MPD from the CDN with the signed token header(s).
  // Use netfilm.world Referer first (moviebox.ph currently triggers 429).
  const UA =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
  const signHeaderKey = dashStream.signHeaderKey || "X-MB-Token";
  const baseTokenHeaders: Record<string, string> = {
    "User-Agent": UA,
    "X-MB-Token": dashStream.signCookie,
    Accept: "*/*",
  };
  if (signHeaderKey !== "X-MB-Token" && signHeaderKey !== "Cookie") {
    baseTokenHeaders[signHeaderKey] = dashStream.signCookie;
  }

  const refererOrigins = [
    "https://netfilm.world",
    "https://moviebox.ph",
  ];

  let mpdRes: Response | null = null;
  let lastFetchError: Error | null = null;

  for (const origin of refererOrigins) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      mpdRes = await fetch(dashStream.url, {
        headers: {
          ...baseTokenHeaders,
          Referer: `${origin}/`,
          Origin: origin,
        },
        signal: controller.signal,
        cache: "no-store",
      });
      clearTimeout(timeout);
      if (mpdRes.ok) {
        break;
      }
    } catch (e) {
      lastFetchError = e as Error;
      mpdRes = null;
    }
  }

  if (!mpdRes) {
    return NextResponse.json(
      { code: 502, message: `CDN fetch failed: ${lastFetchError?.message || "unknown error"}` },
      { status: 502 }
    );
  }

  if (!mpdRes.ok) {
    const status = mpdRes.status === 429 ? 429 : 502;
    return NextResponse.json(
      {
        code: status,
        message:
          mpdRes.status === 429
            ? "CDN rate-limited (429) for the MPD"
            : `CDN returned ${mpdRes.status} for the MPD`,
      },
      { status }
    );
  }

  let mpd = await mpdRes.text();
  if (!mpd || !mpd.includes("<MPD")) {
    return NextResponse.json(
      { code: 502, message: "CDN response was not a valid MPD" },
      { status: 502 }
    );
  }

  // Determine the MPD base URL (everything up to and including the trailing slash).
  const mpdUrl = new URL(dashStream.url);
  const mpdBase = mpdUrl.pathname.split("/").slice(0, -1).join("/") + "/";
  const cdnOrigin = `${mpdUrl.protocol}//${mpdUrl.host}`;
  const cdnBase = `${cdnOrigin}${mpdBase}`;

  // Token to embed in the rewritten segment URLs. We pass it via the query
  // string so the browser's segment fetches don't need a separate cookie
  // jar. The token is short-lived (~3-5 min) and scoped to a URL prefix,
  // so leaking it in the URL is low-risk.
  const token = encodeURIComponent(dashStream.signCookie);

  /**
   * URL-encode a string for use as a query param value, but preserve
   * characters that shaka-player substitutes in SegmentTemplate URLs:
   *   `$`  — `$RepresentationID$`, `$Number$`, `$Bandwidth$`, `$Time$`
   *   `%`  — used in `$Number%05d$`-style format specifiers
   *   `(`, `)` — used in `$Number(5)$`-style format specs (rare)
   *
   * encodeURIComponent() encodes `$` to `%24` and `%` to `%25`, which
   * breaks shaka's placeholder substitution (it looks for literal
   * `$RepresentationID$` and literal `%05d` format specifiers in the
   * URL string, not the URL-encoded forms). So we run encodeURIComponent
   * and then decode `$`, `%`, and the format-specifier parentheses back
   * to their literal forms.
   *
   * The risk: the inner URL is a CDN segment URL. CDN URLs in practice
   * don't contain raw `$`, `%`, `(`, or `)` outside the shaka placeholders
   * (they're file-path-safe), so restoring these characters is safe.
   */
  const encodePreservingShakaPlaceholders = (s: string): string =>
    encodeURIComponent(s)
      .replace(/%24/g, "$")          // $RepresentationID$, $Number$, etc.
      .replace(/%25/g, "%")          // % in $Number%05d$-style specs
      .replace(/%28/g, "(")          // ( in $Number(5)$-style specs
      .replace(/%29/g, ")");         // ) in $Number(5)$-style specs

  /**
   * Build a proxied URL for a (possibly relative) segment URL.
   * Result: /api/dash-segment?url=<encoded absolute url>&token=<token>
   *
   * The `url` value is encoded with `encodePreservingShakaPlaceholders`
   * so that shaka can still substitute `$RepresentationID$`, `$Number$`,
   * etc. in the FINAL URL it constructs.
   */
  const proxyUrl = (rawUrl: string): string => {
    const abs = rawUrl.startsWith("http")
      ? rawUrl
      : rawUrl.startsWith("/")
      ? `${cdnOrigin}${rawUrl}`
      : `${cdnBase}${rawUrl}`;
    return `/api/dash-segment?url=${encodePreservingShakaPlaceholders(abs)}&token=${token}`;
  };

  /**
   * MPD rewriting. The MPD uses <SegmentTemplate> with relative paths:
   *   initialization="init-stream$RepresentationID$.m4s"
   *   media="chunk-stream$RepresentationID$-$Number%05d$.m4s"
   *
   * We must replace these with ABSOLUTE URLs through our proxy. We can't
   * use relative URLs because the browser will resolve them against
   * /api/dash-manifest (the current URL), not against the CDN's URL.
   *
   * We also rewrite any <BaseURL> elements the same way.
   */
  mpd = mpd.replace(
    /\sinitialization="([^"]+)"/g,
    (_m, p1: string) => ` initialization="${proxyUrl(p1)}"`
  );
  mpd = mpd.replace(
    /\smedia="([^"]+)"/g,
    (_m, p1: string) => ` media="${proxyUrl(p1)}"`
  );
  mpd = mpd.replace(
    /<BaseURL>([^<]+)<\/BaseURL>/g,
    (_m, p1: string) => `<BaseURL>${proxyUrl(p1)}</BaseURL>`
  );

  return new NextResponse(mpd, {
    status: 200,
    headers: {
      "Content-Type": "application/dash+xml; charset=utf-8",
      "Cache-Control": "no-store",
      // Allow the manifest to be loaded by the player on the same origin.
      "Access-Control-Allow-Origin": "*",
    },
  });
}
