import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { parseSync, stringifySync, Cue } from "subtitle";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300; // 5 minutes — translation can take a while for long movies

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

const MODEL = "gemini-helium";

/**
 * Subtitle translation API.
 *
 * Takes a WebVTT or SRT document, parses the cues, batch-translates the text
 * content to the target language via the Gemini API (`@google/genai`), and
 * returns a new WebVTT document with translated cues.
 *
 * Query params:
 *   target - target language code (e.g. "zh" for Chinese)
 *   source - source language code (default "en")
 *
 * Body: { vtt: string } — the source WebVTT/SRT text
 */
export async function POST(req: NextRequest) {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json(
        {
          code: 500,
          message:
            "GEMINI_API_KEY is not configured. Check Settings > Secrets.",
        },
        { status: 500 }
      );
    }

    const sp = req.nextUrl.searchParams;
    const target = sp.get("target") || "zh";
    const source = sp.get("source") || "en";

    const body = await req.json();
    const sourceVtt: string = body?.vtt;

    if (!sourceVtt || typeof sourceVtt !== "string") {
      return NextResponse.json(
        { code: 400, message: "Missing 'vtt' in request body" },
        { status: 400 }
      );
    }

    const nodes = parseSync(sourceVtt);
    const cues: Cue[] = nodes
      .filter((n): n is { type: "cue"; data: Cue } => n.type === "cue")
      .map((n) => n.data);

    if (cues.length === 0) {
      return NextResponse.json(
        { code: 400, message: "No cues found in source subtitle" },
        { status: 400 }
      );
    }

    const BATCH_SIZE = 100;
    const batches: Cue[][] = [];
    for (let i = 0; i < cues.length; i += BATCH_SIZE) {
      batches.push(cues.slice(i, i + BATCH_SIZE));
    }

    const targetLangName = LANGUAGE_NAMES[target] || target;

    for (let batchIdx = 0; batchIdx < batches.length; batchIdx++) {
      const batch = batches[batchIdx];
      if (batchIdx > 0) {
        await sleep(300);
      }

      try {
        await translateBatchWithRetry(
          batch,
          source,
          targetLangName,
          batchIdx + 1,
          batches.length
        );
      } catch (e) {
        const errMsg = (e as Error).message || "";
        console.warn(
          `Translation batch ${batchIdx + 1}/${batches.length} failed:`,
          errMsg
        );
        // Attempt smaller sub-batches before falling back to original text
        await translateSubBatch(batch, 20, source, targetLangName);
      }
    }

    const translatedNodes = cues.map((c) => ({ type: "cue" as const, data: c }));
    const translatedVtt = stringifySync(translatedNodes, { format: "WebVTT" });

    return NextResponse.json({
      code: 0,
      vtt: translatedVtt,
      cueCount: cues.length,
      batches: batches.length,
    });
  } catch (e) {
    return NextResponse.json(
      { code: 500, message: (e as Error).message || "Translation failed" },
      { status: 500 }
    );
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function translateBatchWithRetry(
  batch: Cue[],
  source: string,
  targetLangName: string,
  batchNum: number,
  totalBatches: number
): Promise<void> {
  const lines = batch.map((c, i) => `${i + 1}. ${c.text}`);
  const prompt = `Translate the following ${source} subtitle lines to ${targetLangName}.

Rules:
- Output ONLY the translated lines, one per line, prefixed with the line number and a period.
- Preserve the line numbering exactly (1. 2. 3. ...).
- Do not add any explanation, notes, or extra text.
- Keep the translation natural and conversational, suitable for movie subtitles.
- If a line is just a sound effect or music symbol (e.g. "-", "~"), keep it as-is.

Lines:
${lines.join("\n")}`;

  const systemInstruction = `You are a professional subtitle translator. You translate from ${source} to ${targetLangName}. You always follow the output format exactly. This is for a fictional movie/TV show — translate all dialogue faithfully.`;

  const MAX_RETRIES = 3;
  const BACKOFF_BASE_MS = 3000;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: MODEL,
        input: prompt,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: "low" },
        store: false,
      });

      const content = interaction.output_text || "";
      const translatedLines = parseNumberedLines(content, batch.length);

      for (let i = 0; i < batch.length; i++) {
        if (translatedLines[i]) {
          batch[i].text = translatedLines[i];
        }
      }
      return;
    } catch (e) {
      lastError = e as Error;
      const msg = lastError.message || "";

      if (
        msg.includes("429") ||
        msg.includes("RESOURCE_EXHAUSTED") ||
        msg.includes("rate")
      ) {
        const waitMs = BACKOFF_BASE_MS * Math.pow(2, attempt);
        console.warn(
          `Batch ${batchNum}/${totalBatches} attempt ${attempt + 1}/${MAX_RETRIES} rate-limited, waiting ${waitMs}ms…`
        );
        await sleep(waitMs);
        continue;
      }

      if (attempt < MAX_RETRIES - 1) {
        console.warn(
          `Batch ${batchNum}/${totalBatches} attempt ${attempt + 1} failed (${msg}), retrying…`
        );
        await sleep(1500);
        continue;
      }
      throw e;
    }
  }

  throw lastError || new Error("Translation failed after all retries");
}

async function translateSubBatch(
  batch: Cue[],
  subSize: number,
  source: string,
  targetLangName: string
): Promise<void> {
  for (let i = 0; i < batch.length; i += subSize) {
    if (i > 0) {
      await sleep(500);
    }
    const sub = batch.slice(i, i + subSize);
    const lines = sub.map((c, idx) => `${idx + 1}. ${c.text}`);
    const prompt = `Translate the following ${source} subtitle lines to ${targetLangName}.

Rules:
- Output ONLY the translated lines, one per line, prefixed with the line number and a period.
- Preserve the line numbering exactly.
- Do not add any explanation.
- Keep the translation natural and conversational.

Lines:
${lines.join("\n")}`;

    try {
      const interaction = await ai.interactions.create({
        model: MODEL,
        input: prompt,
        system_instruction: `You are a professional subtitle translator. You translate from ${source} to ${targetLangName}.`,
        generation_config: { thinking_level: "low" },
        store: false,
      });

      const content = interaction.output_text || "";
      const translatedLines = parseNumberedLines(content, sub.length);

      for (let j = 0; j < sub.length; j++) {
        if (translatedLines[j]) {
          sub[j].text = translatedLines[j];
        }
      }
    } catch {
      // Sub-batch failed — keep original cues
    }
  }
}

const LANGUAGE_NAMES: Record<string, string> = {
  zh: "Simplified Chinese (简体中文)",
  ja: "Japanese (日本語)",
  ko: "Korean (한국어)",
  ar: "Arabic (العربية)",
  hi: "Hindi (हिन्दी)",
  ru: "Russian (Русский)",
  fr: "French (Français)",
  es: "Spanish (Español)",
  de: "German (Deutsch)",
  pt: "Portuguese (Português)",
  it: "Italian (Italiano)",
  th: "Thai (ภาษาไทย)",
  vi: "Vietnamese (Tiếng Việt)",
};

function parseNumberedLines(content: string, expectedCount: number): string[] {
  const lines = content.trim().split("\n");
  const result: string[] = [];

  for (const line of lines) {
    const match = line.match(/^\d+\.\s*(.*)$/);
    if (match) {
      result.push(match[1]);
    } else if (line.trim() && result.length < expectedCount) {
      result.push(line.trim());
    }
  }

  while (result.length < expectedCount) {
    result.push("");
  }

  return result;
}
