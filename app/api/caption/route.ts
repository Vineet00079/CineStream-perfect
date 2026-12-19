import { NextRequest, NextResponse } from "next/server";
import { getCaptions, MBCaption } from "@/lib/moviebox";
import { fetchOpenSubtitles } from "@/lib/subtitles";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Returns available caption (subtitle) tracks for a stream or title.
 *
 * Merges MovieBox native captions with free OpenSubtitles v3 tracks
 * (resolved via Cinemeta IMDb lookup, no API key required) so every
 * movie and TV episode has multi-language subtitles available.
 *
 * Query params:
 *   streamId    - upstream stream ID (optional if title is provided)
 *   subjectId   - upstream subject ID (optional if title is provided)
 *   detailPath  - upstream detail path (used for the Referer header)
 *   title       - movie/series title for OpenSubtitles fallback
 *   year        - release year (optional)
 *   subjectType - 1 = movie, 2 = series
 *   se          - season number (for series)
 *   ep          - episode number (for series)
 */
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const streamId = sp.get("streamId") || "";
    const subjectId = sp.get("subjectId") || "";
    const detailPath = sp.get("detailPath") || "";
    const title = sp.get("title") || "";
    const year = sp.get("year") || "";
    const subjectType = Number(sp.get("subjectType") ?? "1");
    const se = Number(sp.get("se") ?? "0");
    const ep = Number(sp.get("ep") ?? "0");

    if (!streamId && !subjectId && !title) {
      return NextResponse.json(
        { code: 400, message: "streamId+subjectId or title is required" },
        { status: 400 }
      );
    }

    const [mbResult, osResult] = await Promise.allSettled([
      streamId && subjectId
        ? getCaptions(streamId, subjectId, detailPath)
        : Promise.resolve({ code: 0, data: { captions: [] as MBCaption[] } }),
      title
        ? fetchOpenSubtitles({ title, year: year || undefined, subjectType, se, ep })
        : Promise.resolve([] as MBCaption[]),
    ]);

    const merged: MBCaption[] = [];
    const seenLan = new Set<string>();

    // Prefer MovieBox native captions first (exact timing match for the video)
    if (mbResult.status === "fulfilled" && mbResult.value?.data?.captions) {
      for (const c of mbResult.value.data.captions) {
        const lanKey = (c.lan || "").toLowerCase();
        if (!c.url) continue;
        merged.push({ ...c, source: "moviebox" });
        if (lanKey) seenLan.add(lanKey);
      }
    }

    // Supplement any missing languages (or all languages when MovieBox has none)
    // from OpenSubtitles v3.
    if (osResult.status === "fulfilled" && osResult.value.length > 0) {
      for (const c of osResult.value) {
        const lanKey = (c.lan || "").toLowerCase();
        if (!seenLan.has(lanKey)) {
          merged.push(c);
          seenLan.add(lanKey);
        }
      }
    }

    return NextResponse.json({
      code: 0,
      message: "ok",
      data: { captions: merged },
    });
  } catch (e) {
    return NextResponse.json(
      { code: 500, message: (e as Error).message },
      { status: 500 }
    );
  }
}
