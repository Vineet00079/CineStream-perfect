import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Lightweight API health check for upstream services (no secrets exposed).
 */
export async function GET() {
  const check = async (url: string) => {
    const start = Date.now();
    try {
      const res = await fetch(url, {
        method: "GET",
        signal: AbortSignal.timeout(4000),
        cache: "no-store",
      });
      return { ok: res.ok, status: res.status, latencyMs: Date.now() - start };
    } catch (e) {
      return {
        ok: false,
        status: 0,
        latencyMs: Date.now() - start,
        error: (e as Error).message,
      };
    }
  };

  const [moviebox, subtitles] = await Promise.all([
    check("https://h5-api.aoneroom.com/wefeed-h5api-bff/subject/trending"),
    check("https://opensubtitles-v3.strem.io/subtitles/movie/tt1375666.json"),
  ]);

  return NextResponse.json({
    ok: moviebox.ok,
    services: {
      moviebox,
      opensubtitles: subtitles,
      geminiTranslationConfigured: Boolean(process.env.GEMINI_API_KEY),
    },
    timestamp: new Date().toISOString(),
  });
}
