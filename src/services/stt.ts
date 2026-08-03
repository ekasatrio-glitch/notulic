import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  getDeepgramApiKey, getDeepgramBaseUrl, getDeepgramLanguage, getDeepgramModel,
  getSttApiKey, getSttBaseUrl, getSttModel, getSttProvider,
} from "../utils/config.js";
import { generateAllOutputs, getMimeType, type TokenUsage } from "./ai.js";

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
  speaker?: string;
}

export interface TranscriptionResult {
  text: string;
  segments: TranscriptSegment[];
  provider: string;
  model: string;
  usage?: TokenUsage;
  costUsd?: number;
}

function normalizeSegments(value: unknown): TranscriptSegment[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((segment: any) => {
    const text = String(segment?.text || "").trim();
    const start = Number(segment?.start);
    const end = Number(segment?.end);
    if (!text || !Number.isFinite(start) || !Number.isFinite(end)) return [];
    return [{ start, end, text, speaker: segment?.speaker ? String(segment.speaker) : undefined }];
  });
}

function wordsToSegments(value: unknown): TranscriptSegment[] {
  const words = normalizeSegments(value);
  const segments: TranscriptSegment[] = [];
  let current: TranscriptSegment[] = [];
  for (const word of words) {
    current.push(word);
    const duration = current.at(-1)!.end - current[0].start;
    if (current.length >= 12 || duration >= 6 || /[.!?]$/.test(word.text)) {
      segments.push({
        start: current[0].start,
        end: current.at(-1)!.end,
        text: current.map(item => item.text).join(" "),
        speaker: current[0].speaker,
      });
      current = [];
    }
  }
  if (current.length > 0) {
    segments.push({
      start: current[0].start,
      end: current.at(-1)!.end,
      text: current.map(item => item.text).join(" "),
      speaker: current[0].speaker,
    });
  }
  return segments;
}

class SttHttpError extends Error {
  constructor(public provider: string, public status: number, detail: string) {
    super(`${provider} STT failed (${status}): ${detail}`);
  }
}

function shouldFallbackFromXai(error: unknown): boolean {
  if (!(error instanceof SttHttpError) || error.provider !== "xAI") return false;
  return error.status === 402 || error.status === 429
    || (error.status === 403 && /quota|credit|balance|billing|spend/i.test(error.message));
}

function mediaDuration(filePath: string): number {
  try {
    return Number(execFileSync("ffprobe", [
      "-v", "error", "-show_entries", "format=duration",
      "-of", "default=noprint_wrappers=1:nokey=1", filePath,
    ], { encoding: "utf8" }).trim()) || 0;
  } catch {
    return 0;
  }
}

async function transcribeXai(filePath: string): Promise<TranscriptionResult> {
  const apiKey = getSttApiKey();
  if (!apiKey) throw new Error("STT_API_KEY or XAI_API_KEY is required for xAI transcription.");
  const model = getSttModel();
  const form = new FormData();
  const bytes = fs.readFileSync(filePath);
  form.append("format", "true");
  form.append("language", "id");
  // xAI requires the file to be the final multipart field.
  form.append("file", new Blob([bytes]), path.basename(filePath));

  const response = await fetch(`${getSttBaseUrl()}/stt`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(30 * 60 * 1000),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new SttHttpError("xAI", response.status, detail);
  }
  const data: any = await response.json();
  const segments = wordsToSegments(data.words);
  const text = String(data.text || segments.map(segment => segment.text).join(" ")).trim();
  if (!text) throw new Error("xAI STT returned an empty transcript.");
  const duration = Number(data.duration || 0) || mediaDuration(filePath);
  return {
    text,
    segments,
    provider: "xai",
    model,
    costUsd: duration > 0 ? duration / 3600 * 0.10 : undefined,
  };
}

async function transcribeDeepgram(filePath: string): Promise<TranscriptionResult> {
  const apiKey = getDeepgramApiKey();
  if (!apiKey) throw new Error("DEEPGRAM_API_KEY is required for Deepgram fallback transcription.");
  const model = getDeepgramModel();
  const query = new URLSearchParams({
    model,
    language: getDeepgramLanguage(),
    smart_format: "true",
    punctuate: "true",
  });
  const response = await fetch(`${getDeepgramBaseUrl()}/listen?${query}`, {
    method: "POST",
    headers: {
      Authorization: `Token ${apiKey}`,
      "Content-Type": getMimeType(filePath),
    },
    body: fs.readFileSync(filePath),
    signal: AbortSignal.timeout(30 * 60 * 1000),
  });
  if (!response.ok) {
    throw new SttHttpError("Deepgram", response.status, await response.text());
  }
  const data: any = await response.json();
  const alternative = data?.results?.channels?.[0]?.alternatives?.[0];
  const words = Array.isArray(alternative?.words)
    ? alternative.words.map((word: any) => ({
        text: word.punctuated_word || word.word,
        start: word.start,
        end: word.end,
        speaker: word.speaker,
      }))
    : [];
  const segments = wordsToSegments(words);
  const text = String(alternative?.transcript || segments.map(segment => segment.text).join(" ")).trim();
  if (!text) throw new Error("Deepgram STT returned an empty transcript.");
  return { text, segments, provider: "deepgram", model };
}

async function transcribeGemini(filePath: string, aiMode?: "standard" | "caveman" | "rtk"): Promise<TranscriptionResult> {
  const apiKey = getSttApiKey();
  if (!apiKey) throw new Error("GEMINI_API_KEY is required for Gemini transcription.");
  const result = await generateAllOutputs(apiKey, filePath, undefined, {
    notulen: false,
    transkrip: true,
    subtitle: false,
  }, { aiMode, modelName: getSttModel() });
  return {
    text: result.transkrip.trim(),
    segments: [],
    provider: "gemini",
    model: getSttModel(),
    usage: result.usage,
  };
}

export async function transcribeAudio(
  filePath: string,
  aiMode?: "standard" | "caveman" | "rtk",
): Promise<TranscriptionResult> {
  if (getSttProvider() !== "xai") return transcribeGemini(filePath, aiMode);
  try {
    return await transcribeXai(filePath);
  } catch (error) {
    if (!getDeepgramApiKey() || !shouldFallbackFromXai(error)) throw error;
    console.warn(`[Notulic STT] xAI quota unavailable; falling back to Deepgram (${getDeepgramModel()}, language=${getDeepgramLanguage()}).`);
    return transcribeDeepgram(filePath);
  }
}

export function offsetSegments(segments: TranscriptSegment[], offsetSeconds: number): TranscriptSegment[] {
  return segments.map(segment => ({
    ...segment,
    start: segment.start + offsetSeconds,
    end: segment.end + offsetSeconds,
  }));
}

function srtTimestamp(seconds: number): string {
  const millis = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(millis / 3_600_000);
  const minutes = Math.floor((millis % 3_600_000) / 60_000);
  const secs = Math.floor((millis % 60_000) / 1000);
  const ms = millis % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

export function segmentsToSrt(segments: TranscriptSegment[]): string {
  return segments.map((segment, index) => [
    String(index + 1),
    `${srtTimestamp(segment.start)} --> ${srtTimestamp(segment.end)}`,
    segment.speaker ? `${segment.speaker}: ${segment.text}` : segment.text,
    "",
  ].join("\n")).join("\n");
}
