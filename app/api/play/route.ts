import { NextRequest, NextResponse } from "next/server";
import { getDownloads, getPlayInfo, MBStream } from "@/lib/moviebox";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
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

    // Fetch /subject/play and /subject/download in parallel.
    // /subject/download often unlocks a free 720p MP4 on a separate CDN host
    // (bcdnw.hakunaymatata.com) when /subject/play locks 720p as VIP.
    const [playRes, dlRes] = await Promise.allSettled([
      getPlayInfo(subjectId, detailPath, se, ep),
      getDownloads(subjectId, detailPath, se, ep),
    ]);

    if (playRes.status !== "fulfilled") {
      throw playRes.reason;
    }

    const play = playRes.value;
    if (play.code === 0 && play.data && dlRes.status === "fulfilled" && dlRes.value?.data?.downloads) {
      const existing = play.data.streams || [];
      const merged: MBStream[] = [...existing];
      const existingUrls = new Set(existing.map((s) => s.url).filter(Boolean));
      const existingResWithUrl = new Set(
        existing
          .filter((s) => s.url && !s.vipLocked)
          .map((s) => String(s.resolutions || "").split(",")[0])
      );

      for (const dl of dlRes.value.data.downloads) {
        if (!dl.url || existingUrls.has(dl.url)) continue;
        const resStr = String(dl.resolution || "");
        // Always include alternate CDN host URLs for resolutions not unlocked in /play,
        // or add as a mirror with a unique id so fallback can try bcdnw if bcdnxw fails.
        if (!existingResWithUrl.has(resStr)) {
          // Replace the locked VIP placeholder or append
          const lockedIdx = merged.findIndex(
            (s) => s.vipLocked && !s.url && String(s.resolutions || "").split(",")[0] === resStr
          );
          const unlocked: MBStream = {
            format: dl.format || "MP4",
            id: `dl-${dl.id}`,
            url: dl.url,
            resolutions: resStr,
            size: dl.size,
            duration: dl.duration,
            codecName: dl.codecName,
            vipLocked: false,
          };
          if (lockedIdx >= 0) {
            merged[lockedIdx] = unlocked;
          } else {
            merged.push(unlocked);
          }
          existingUrls.add(dl.url);
          existingResWithUrl.add(resStr);
        } else {
          // Keep alternate CDN mirror (e.g. bcdnw vs bcdnxw) as an extra fallback option
          merged.push({
            format: dl.format || "MP4",
            id: `dl-${dl.id}`,
            url: dl.url,
            resolutions: resStr,
            size: dl.size,
            duration: dl.duration,
            codecName: dl.codecName,
            vipLocked: false,
          });
          existingUrls.add(dl.url);
        }
      }

      play.data.streams = merged;
    }

    return NextResponse.json(play);
  } catch (e) {
    return NextResponse.json(
      { code: 500, message: (e as Error).message },
      { status: 500 }
    );
  }
}
