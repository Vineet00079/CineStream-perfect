/**
 * Free, zero-API-key universal subtitle provider powered by
 * Stremio Cinemeta (title -> IMDb ID) + OpenSubtitles v3 public addon.
 *
 * Used as a fallback and supplement to MovieBox native captions so
 * virtually every movie and TV episode has multi-language subtitles.
 */

import type { MBCaption } from "./moviebox";

const CINEMETA_BASE = "https://v3-cinemeta.strem.io";
const OPENSUBTITLES_BASE = "https://opensubtitles-v3.strem.io";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

// Map OpenSubtitles ISO-639-2 / 3-letter codes to 2-letter codes + display names
const LANG_MAP: Record<string, { code: string; name: string }> = {
  eng: { code: "en", name: "English" },
  spa: { code: "es", name: "Español" },
  fre: { code: "fr", name: "Français" },
  fra: { code: "fr", name: "Français" },
  hin: { code: "hi", name: "हिन्दी" },
  ara: { code: "ar", name: "العربية" },
  por: { code: "pt", name: "Português" },
  pob: { code: "ptbr", name: "Português (BR)" },
  chi: { code: "zh", name: "中文" },
  zho: { code: "zh", name: "中文" },
  zht: { code: "zh", name: "中文 (繁體)" },
  jpn: { code: "ja", name: "日本語" },
  kor: { code: "ko", name: "한국어" },
  ger: { code: "de", name: "Deutsch" },
  deu: { code: "de", name: "Deutsch" },
  ita: { code: "it", name: "Italiano" },
  rus: { code: "ru", name: "Русский" },
  tur: { code: "tr", name: "Türkçe" },
  ind: { code: "id", name: "Bahasa Indonesia" },
  msa: { code: "ms", name: "Bahasa Melayu" },
  may: { code: "ms", name: "Bahasa Melayu" },
  tha: { code: "th", name: "ภาษาไทย" },
  vie: { code: "vi", name: "Tiếng Việt" },
  tgl: { code: "tl", name: "Filipino" },
  fil: { code: "tl", name: "Filipino" },
  pol: { code: "pl", name: "Polski" },
  dut: { code: "nl", name: "Nederlands" },
  nld: { code: "nl", name: "Nederlands" },
  ben: { code: "bn", name: "বাংলা" },
  urd: { code: "ur", name: "اردو" },
  tam: { code: "ta", name: "தமிழ்" },
  tel: { code: "te", name: "తెలుగు" },
  per: { code: "fa", name: "فارسی" },
  fas: { code: "fa", name: "فارسی" },
  heb: { code: "he", name: "עברית" },
  ukr: { code: "uk", name: "Українська" },
  ron: { code: "ro", name: "Română" },
  rum: { code: "ro", name: "Română" },
  swe: { code: "sv", name: "Svenska" },
  nor: { code: "no", name: "Norsk" },
  dan: { code: "da", name: "Dansk" },
  fin: { code: "fi", name: "Suomi" },
  ell: { code: "el", name: "Ελληνικά" },
  gre: { code: "el", name: "Ελληνικά" },
  ces: { code: "cs", name: "Čeština" },
  cze: { code: "cs", name: "Čeština" },
  hun: { code: "hu", name: "Magyar" },
};

const CACHE_TTL_MS = 10 * 60 * 1000;
const imdbCache = new Map<string, { at: number; imdbId: string | null }>();
const subCache = new Map<string, { at: number; captions: MBCaption[] }>();

/** Strip MovieBox season tags like "Lucifer S1-S6" or "[Hindi]" for cleaner matching. */
export function cleanSearchTitle(raw: string): string {
  return raw
    .replace(/\s*\bS\d+\s*[-–]\s*S?\d+\b/gi, "")
    .replace(/\s*\bSeason\s*\d+\b/gi, "")
    .replace(/\s*\[[^\]]*\]/g, "")
    .replace(/\s*\((?:19|20)\d{2}\)\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

interface CinemetaMeta {
  imdb_id?: string;
  id?: string;
  name?: string;
  releaseInfo?: string;
}

export async function lookupImdbId(
  title: string,
  subjectType: number,
  year?: string
): Promise<string | null> {
  const cleaned = cleanSearchTitle(title);
  if (!cleaned) return null;

  const isSeries = subjectType === 2;
  const mediaType = isSeries ? "series" : "movie";
  const cacheKey = `${mediaType}:${cleaned.toLowerCase()}:${year || ""}`;
  const hit = imdbCache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return hit.imdbId;
  }

  try {
    const url = `${CINEMETA_BASE}/catalog/${mediaType}/top/search=${encodeURIComponent(
      cleaned
    )}.json`;
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
    });
    if (!res.ok) {
      imdbCache.set(cacheKey, { at: Date.now(), imdbId: null });
      return null;
    }
    const json = (await res.json()) as { metas?: CinemetaMeta[] };
    const metas = json?.metas || [];
    if (metas.length === 0) {
      imdbCache.set(cacheKey, { at: Date.now(), imdbId: null });
      return null;
    }

    const lowerClean = cleaned.toLowerCase();
    const match =
      (year
        ? metas.find(
            (m) =>
              m.name?.toLowerCase() === lowerClean &&
              m.releaseInfo?.startsWith(year)
          )
        : undefined) ||
      metas.find((m) => m.name?.toLowerCase() === lowerClean) ||
      (year ? metas.find((m) => m.releaseInfo?.startsWith(year)) : undefined) ||
      metas[0];

    const imdbId = match?.imdb_id || (match?.id?.startsWith("tt") ? match.id : null);
    imdbCache.set(cacheKey, { at: Date.now(), imdbId });
    return imdbId;
  } catch {
    return null;
  }
}

interface OpenSubEntry {
  id: string;
  url: string;
  lang: string;
  SubEncoding?: string;
  subtitleFileName?: string;
}

export async function fetchOpenSubtitles(params: {
  title?: string;
  year?: string;
  imdbId?: string;
  subjectType?: number;
  se?: number;
  ep?: number;
}): Promise<MBCaption[]> {
  const isSeries = params.subjectType === 2 || (!!params.se && params.se > 0);
  const imdbId =
    params.imdbId && params.imdbId.startsWith("tt")
      ? params.imdbId
      : params.title
      ? await lookupImdbId(params.title, isSeries ? 2 : 1, params.year)
      : null;

  if (!imdbId) return [];

  const se = params.se && params.se > 0 ? params.se : 1;
  const ep = params.ep && params.ep > 0 ? params.ep : 1;
  const path = isSeries
    ? `/subtitles/series/${imdbId}:${se}:${ep}.json`
    : `/subtitles/movie/${imdbId}.json`;

  const cacheKey = path;
  const hit = subCache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return hit.captions;
  }

  try {
    const res = await fetch(`${OPENSUBTITLES_BASE}${path}`, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: AbortSignal.timeout(7000),
      cache: "no-store",
    });
    if (!res.ok) return [];

    const json = (await res.json()) as { subtitles?: OpenSubEntry[] };
    const entries = json?.subtitles || [];
    if (entries.length === 0) return [];

    // Deduplicate to the cleanest track per language (preferring UTF-8 and non-CAM)
    const bestByLan = new Map<string, { score: number; caption: MBCaption }>();

    for (const entry of entries) {
      if (!entry.url || !entry.lang) continue;
      const rawLang = entry.lang.toLowerCase();
      const mapped = LANG_MAP[rawLang] || {
        code: rawLang.slice(0, 2),
        name: rawLang.toUpperCase(),
      };
      const fileName = (entry.subtitleFileName || "").toLowerCase();
      let score = 0;
      if ((entry.SubEncoding || "").toUpperCase().includes("UTF")) score += 3;
      if (!fileName.includes("cam") && !fileName.includes("ts.")) score += 2;
      if (fileName.includes("web") || fileName.includes("bluray") || fileName.includes("hdtv")) score += 1;

      const existing = bestByLan.get(mapped.code);
      if (!existing || score > existing.score) {
        bestByLan.set(mapped.code, {
          score,
          caption: {
            id: `os-${entry.id}`,
            lan: mapped.code,
            lanName: mapped.name,
            url: entry.url,
            source: "opensubtitles",
          },
        });
      }
    }

    const captions = Array.from(bestByLan.values()).map((v) => v.caption);
    subCache.set(cacheKey, { at: Date.now(), captions });
    return captions;
  } catch {
    return [];
  }
}
