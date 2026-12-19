import { NextRequest, NextResponse } from "next/server";
import { fetchOpenSubtitles, lookupImdbId } from "@/lib/subtitles";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Search online subtitles for any movie or TV episode using
 * Cinemeta (IMDb lookup) + OpenSubtitles v3 public addon (no API key).
 *
 * Query params:
 *   title       - movie or series title
 *   year        - optional 4-digit release year
 *   imdbId      - optional IMDb ID (e.g. tt1375666)
 *   subjectType - 1 = movie, 2 = series
 *   se          - season number (for series)
 *   ep          - episode number (for series)
 */
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const title = sp.get("title") || undefined;
    const year = sp.get("year") || undefined;
    const imdbIdParam = sp.get("imdbId") || undefined;
    const subjectType = Number(sp.get("subjectType") ?? "1");
    const se = Number(sp.get("se") ?? "0");
    const ep = Number(sp.get("ep") ?? "0");

    if (!title && !imdbIdParam) {
      return NextResponse.json(
        { code: 400, message: "title or imdbId is required" },
        { status: 400 }
      );
    }

    const resolvedImdb =
      imdbIdParam || (title ? await lookupImdbId(title, subjectType, year) : null);

    const captions = await fetchOpenSubtitles({
      title,
      year,
      imdbId: resolvedImdb ?? undefined,
      subjectType,
      se,
      ep,
    });

    return NextResponse.json({
      code: 0,
      data: {
        imdbId: resolvedImdb,
        captions,
      },
    });
  } catch (e) {
    return NextResponse.json(
      { code: 500, message: (e as Error).message },
      { status: 500 }
    );
  }
}
