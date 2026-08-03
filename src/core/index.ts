import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { generateAllOutputs, generateNotulenFromTranscript, type GenerateAllOutputsResult, type TokenUsage } from "../services/ai.js";
import { transcribeAudio, offsetSegments, segmentsToSrt, type TranscriptSegment, type TranscriptionResult } from "../services/stt.js";
import { analyzeVisualContext } from "../services/vision.js";
import { isUrl, downloadMediaFromUrl } from "../utils/downloader.js";
import { convertMarkdownToPdf } from "../utils/pdfConverter.js";
import { createScreenshotPdf } from "../utils/screenshotPdf.js";
import { isVideoFile } from "../utils/media.js";
import { calculateCost } from "../utils/pricing.js";
import { getApiKey, getNotesModel, getResourceLimits, getSttCacheModel, getSttModel, getSttProvider, getVisionModel } from "../utils/config.js";
import { acquireJobLock } from "../utils/jobControl.js";
import { getTranscriptCacheDir, hashFile, pruneCache } from "../utils/cache.js";
import type { AiOptimizationMode } from "../services/aiOptimizer.js";

export interface NotulicCoreOptions {
  /** Target file path (audio/video) or web/YouTube URL */
  input: string;
  /** Path to slides PDF for additional context */
  slides?: string;
  /** Custom output directory. Defaults to ./data/output/<name>_<timestamp> */
  outputDir?: string;
  /** Gemini API Key. If not provided, falls back to GEMINI_API_KEY env or config */
  apiKey?: string;
  /** Model name override. Default: gemini-flash-latest */
  modelName?: string;
  /** AI prompt token optimization mode: 'standard' | 'caveman' | 'rtk' */
  aiMode?: AiOptimizationMode;
  /** Deliverables to generate */
  outputs?: {
    notulen?: boolean;   // default: true
    transkrip?: boolean; // default: true
    subtitle?: boolean;  // default: true
  };
  /** Whether to extract slide screenshot images from video (default: true) */
  extractScreenshots?: boolean;
  /** Generate a subtitle SRT file (default: false in Hermes robust mode) */
  includeSubtitle?: boolean;
  /** Split transcript generation into audio chunks of this many minutes (default: 15) */
  transcriptChunkMinutes?: number;
  /** Select visual context for the notes pass. slides_only skips video frames when slides are supplied. */
  visualContext?: "video_frames" | "slides_only" | "both";
  /** Make notes from the completed transcript instead of re-uploading full audio/video (default: true). */
  notesFromTranscript?: boolean;
  /** Scene-change threshold used to detect slide/screen changes (default: 0.12; lower catches more changes). */
  screenshotSceneThreshold?: number;
  /** Receive bounded progress events for async workers and agents. */
  onProgress?: (event: NotulicProgressEvent) => void;
}

export type NotulicProgressEvent =
  | { stage: "preparing" }
  | { stage: "transcribing"; currentChunk: number; totalChunks: number; provider: string }
  | { stage: "analyzing_visuals"; model: string }
  | { stage: "generating_notes"; model: string }
  | { stage: "generating_pdf" }
  | { stage: "completed" };

const MAX_INPUT_BYTES = 10 * 1024 ** 3;
const MIN_FREE_BYTES_FOR_LARGE_MEDIA = 12 * 1024 ** 3;

function preflightLargeMedia(mediaPath: string): void {
  const size = fs.statSync(mediaPath).size;
  if (size > MAX_INPUT_BYTES) throw new Error("Input exceeds Notulic's supported 10 GB maximum.");
  const minimumFreeBytes = getResourceLimits().minFreeDiskGb * 1024 ** 3;
  const free = execFileSync("df", ["-Pk", path.dirname(mediaPath)], { encoding: "utf8" }).trim().split("\n").at(-1)?.trim().split(/\s+/)[3];
  const required = size >= 1024 ** 3 ? Math.max(MIN_FREE_BYTES_FOR_LARGE_MEDIA, minimumFreeBytes) : minimumFreeBytes;
  if (!free || Number(free) * 1024 < required) {
    throw new Error(`Insufficient free disk. At least ${Math.ceil(required / 1024 ** 3)} GB free is required.`);
  }
}

function prepareSlidesForAI(slidesPath: string | undefined): { path?: string; cleanup?: () => void } {
  if (!slidesPath) return {};
  const ext = path.extname(slidesPath).toLowerCase();
  if (ext !== ".ppt" && ext !== ".pptx") return { path: slidesPath };

  const conversionDir = fs.mkdtempSync(path.join(os.tmpdir(), "notulic-slides-"));
  try {
    execFileSync("soffice", ["--headless", "--convert-to", "pdf", "--outdir", conversionDir, slidesPath], { stdio: "ignore" });
    const pdfPath = path.join(conversionDir, `${path.basename(slidesPath, ext)}.pdf`);
    if (!fs.existsSync(pdfPath)) throw new Error("LibreOffice did not produce a PDF from the slide deck.");
    return { path: pdfPath, cleanup: () => fs.rmSync(conversionDir, { recursive: true, force: true }) };
  } catch (error: any) {
    fs.rmSync(conversionDir, { recursive: true, force: true });
    throw new Error(`Could not convert ${ext} slides to PDF. Install LibreOffice (soffice) or provide a PDF. ${error?.message || error}`);
  }
}

function extractVisualContextFrames(mediaPath: string, outputDir: string, sceneThreshold: number): string[] {
  const screenshotsDir = path.join(outputDir, "screenshots");
  fs.mkdirSync(screenshotsDir, { recursive: true });
  const threshold = Math.min(0.9, Math.max(0.01, sceneThreshold));
  // Detect visual discontinuities: this captures a slide/screen change once,
  // rather than taking arbitrary periodic frames.
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", mediaPath,
    "-vf", `select='gt(scene,${threshold})',scale=-2:720`, "-vsync", "vfr",
    path.join(screenshotsDir, "slide_%04d.jpg")], { stdio: "ignore" });
  return fs.readdirSync(screenshotsDir).filter(f => /^slide_\d+\.jpg$/.test(f)).sort().map(f => path.join(screenshotsDir, f));
}

function splitAudioForTranscript(mediaPath: string, chunkMinutes: number): { dir: string; files: string[] } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "notulic-transcript-"));
  const segmentSeconds = Math.max(60, Math.floor(chunkMinutes * 60));
  try {
    execFileSync("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-y", "-i", mediaPath,
      "-vn", "-ac", "1", "-ar", "16000", "-c:a", "aac", "-b:a", "48k",
      "-f", "segment", "-segment_time", String(segmentSeconds),
      path.join(dir, "part_%03d.m4a")
    ], { stdio: "ignore" });
    const files = fs.readdirSync(dir).filter((file) => /^part_\d+\.m4a$/.test(file)).sort().map((file) => path.join(dir, file));
    if (files.length === 0) throw new Error("FFmpeg did not create transcript audio chunks.");
    return { dir, files };
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

export interface NotulicCoreResult {
  success: boolean;
  recordingName: string;
  outputDir: string;
  files: {
    notulenMd?: string;
    notulenPdf?: string;
    transkripTxt?: string;
    subtitleSrt?: string;
    screenshotsDir?: string;
    screenshotsPdf?: string;
    processJson?: string;
  };
  tokenUsage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  costUsd?: {
    inputCostUsd: number;
    outputCostUsd: number;
    totalCostUsd: number;
  };
  durationSeconds: number;
  requiresApiKey?: boolean;
  error?: string;
}

/**
 * Notulic Core Engine API - Main programmatic interface for Hermes Agent & integrations.
 */
export async function processNotulicMedia(options: NotulicCoreOptions): Promise<NotulicCoreResult> {
  const startTime = Date.now();
  const apiKey = options.apiKey || getApiKey() || process.env.GEMINI_API_KEY;

  let mediaPath: string;
  let recordingName = "notulic_session";
  let cleanupSlides = () => {};
  let releaseJob = () => {};

  try {
    releaseJob = acquireJobLock();
    pruneCache();
    options.onProgress?.({ stage: "preparing" });
    // 1. Resolve media file or download link
    if (isUrl(options.input)) {
      const downloadRes = await downloadMediaFromUrl(options.input, { downloadVideo: true });
      mediaPath = downloadRes.filePath;
      recordingName = downloadRes.title;
    } else {
      mediaPath = path.resolve(options.input);
      if (!fs.existsSync(mediaPath)) {
        return {
          success: false,
          recordingName,
          outputDir: options.outputDir || "",
          files: {},
          durationSeconds: 0,
          error: `Media file not found: ${mediaPath}`
        };
      }
      recordingName = path.basename(mediaPath, path.extname(mediaPath));
    }
    preflightLargeMedia(mediaPath);

    // 2. Validate slides and convert PowerPoint decks locally to a PDF that Gemini can read.
    let slidesPath = options.slides;
    if (slidesPath) {
      slidesPath = path.resolve(slidesPath);
      if (!fs.existsSync(slidesPath)) {
        return {
          success: false,
          recordingName,
          outputDir: options.outputDir || "",
          files: {},
          durationSeconds: 0,
          error: `Slides file not found: ${slidesPath}`
        };
      }
      const prepared = prepareSlidesForAI(slidesPath);
      slidesPath = prepared.path;
      cleanupSlides = prepared.cleanup || cleanupSlides;
    }

    // 3. Prepare output directory early so visual context screenshots can be reused for notes.
    const outputDir = options.outputDir
      ? path.resolve(options.outputDir)
      : path.resolve(process.cwd(), "data", `${recordingName}_${new Date().toISOString().replace(/[:.]/g, "-")}`);
    fs.mkdirSync(outputDir, { recursive: true });

    // 4. Configure outputs. Subtitle is opt-in in the robust Hermes workflow,
    // because it duplicates a long transcript with timestamps in the same model response.
    const runNotulen = options.outputs?.notulen !== false;
    const runTranskrip = options.outputs?.transkrip !== false;
    const runSubtitle = options.includeSubtitle === true && options.outputs?.subtitle !== false;

    if (!runNotulen && !runTranskrip && !runSubtitle) {
      return {
        success: false,
        recordingName,
        outputDir: options.outputDir || "",
        files: {},
        durationSeconds: 0,
        error: "No outputs selected. At least one output (notulen, transkrip, subtitle) must be true."
      };
    }

    // 4. Generate the short structured note separately from the long transcript.
    // This keeps a 90+ minute recording from requiring one huge model response.
    // Notes default to transcript-first, avoiding a second full-media multimodal request.
    // Full-media notes remain available for explicit visual analysis or subtitle generation.
    const notesFromTranscript = options.notesFromTranscript !== false && runNotulen;
    if (!notesFromTranscript && runNotulen && (options.modelName || getNotesModel()).toLowerCase().startsWith("deepseek-")) {
      throw new Error("DeepSeek notes are text-only. Use transcript-first notes; Gemini Vision will analyze slides/screenshots separately.");
    }
    let aiOutputs: GenerateAllOutputsResult = !notesFromTranscript && runNotulen
      ? await generateAllOutputs(
          apiKey || (() => { throw new Error("GEMINI_API_KEY is required for --notes-from-media."); })(),
          mediaPath,
          slidesPath,
          { notulen: true, transkrip: false, subtitle: false },
          {
            aiMode: options.aiMode,
            visualContext: options.visualContext || "video_frames",
            modelName: options.modelName,
          }
        )
      : { notulen: "", transkrip: "", subtitle: "" };

    let transcriptText = "";
    let transcriptSegments: TranscriptSegment[] = [];
    let sttUsage: TokenUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
    let sttCostUsd = 0;
    let sttCacheHit = false;
    let sttProviderUsed: string = getSttProvider();
    let sttModelUsed: string = getSttModel();
    const needTranscript = runTranskrip || runSubtitle || notesFromTranscript;
    if (needTranscript) {
      const chunkMinutes = options.transcriptChunkMinutes ?? 15;
      const sttProvider = getSttProvider();
      const sttModel = getSttModel();
      const sttCacheModel = getSttCacheModel();
      const sourceHash = hashFile(mediaPath);
      const cacheDir = getTranscriptCacheDir(sourceHash, sttProvider, sttCacheModel, chunkMinutes);
      const transcriptCache = path.join(cacheDir, "transcript.json");
      let cached: any;
      if (fs.existsSync(transcriptCache)) {
        try {
          cached = JSON.parse(fs.readFileSync(transcriptCache, "utf8"));
          if (!String(cached.text || "").trim()) throw new Error("empty transcript");
        } catch {
          fs.rmSync(transcriptCache, { force: true });
          console.warn("[Notulic Core] Ignoring invalid transcript cache entry.");
        }
      }
      if (cached) {
        transcriptText = String(cached.text || "");
        transcriptSegments = Array.isArray(cached.segments) ? cached.segments : [];
        sttProviderUsed = String(cached.provider || sttProvider);
        sttModelUsed = String(cached.model || sttModel);
        sttCacheHit = true;
        console.log(`[Notulic Core] Using cached ${sttProvider} transcript (${sourceHash.slice(0, 12)}).`);
      } else {
        const chunks = splitAudioForTranscript(mediaPath, chunkMinutes);
        try {
          const transcriptParts: string[] = [];
          const providers = new Set<string>();
          const models = new Set<string>();
          for (let index = 0; index < chunks.files.length; index += 1) {
            console.log(`[Notulic Core] Transcribing part ${index + 1}/${chunks.files.length} via ${sttProvider}...`);
            options.onProgress?.({ stage: "transcribing", currentChunk: index + 1, totalChunks: chunks.files.length, provider: sttProvider });
            const part: TranscriptionResult = await transcribeAudio(chunks.files[index], options.aiMode);
            providers.add(part.provider);
            models.add(part.model);
            transcriptParts.push(part.text.trim());
            transcriptSegments.push(...offsetSegments(part.segments, index * chunkMinutes * 60));
            sttUsage.promptTokens += part.usage?.promptTokens || 0;
            sttUsage.completionTokens += part.usage?.completionTokens || 0;
            sttUsage.totalTokens += part.usage?.totalTokens || 0;
            sttCostUsd += part.costUsd || 0;
          }
          sttProviderUsed = [...providers].join("+") || sttProvider;
          sttModelUsed = [...models].join("+") || sttModel;
          transcriptText = transcriptParts.filter(Boolean).join("\n\n");
          fs.writeFileSync(transcriptCache, JSON.stringify({
            sourceHash, provider: sttProviderUsed, model: sttModelUsed, cacheModel: sttCacheModel, chunkMinutes,
            text: transcriptText, segments: transcriptSegments, usage: sttUsage, costUsd: sttCostUsd,
          }, null, 2), { mode: 0o600 });
        } finally {
          fs.rmSync(chunks.dir, { recursive: true, force: true });
        }
      }
    }

    // Screenshot output doubles as bounded visual context for transcript-first notes.
    // This runs only when the user explicitly enabled screenshots.
    const isVideo = isVideoFile(mediaPath);
    const allowScreenshots = options.extractScreenshots === true;
    const visualContextPaths = isVideo && allowScreenshots
      ? extractVisualContextFrames(mediaPath, outputDir, options.screenshotSceneThreshold ?? 0.12)
      : [];

    let visualText = "";
    let visualUsage: TokenUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
    let visualCacheHit = false;
    let visualAnalyzed = false;
    const visualInputs = [...(slidesPath ? [slidesPath] : []), ...visualContextPaths];
    if (runNotulen && notesFromTranscript && visualInputs.length > 0) {
      options.onProgress?.({ stage: "analyzing_visuals", model: getVisionModel() });
      const visual = await analyzeVisualContext(visualInputs);
      visualText = visual.text;
      visualUsage = visual.usage || visualUsage;
      visualCacheHit = visual.cacheHit;
      visualAnalyzed = true;
    }

    if (runNotulen && notesFromTranscript) {
      options.onProgress?.({ stage: "generating_notes", model: options.modelName || getNotesModel() });
      const notes = await generateNotulenFromTranscript(
        options.apiKey,
        transcriptText,
        { aiMode: options.aiMode, visualContextText: visualText, modelName: options.modelName }
      );
      aiOutputs.notulen = notes.text;
      aiOutputs.usage = notes.usage;
    }

    // 5. Output directory was prepared before transcription so screenshots can be reused.

    const resultFiles: NotulicCoreResult["files"] = {};

    // 6. Write Deliverables
    if (runNotulen && aiOutputs.notulen) {
      const notulenMdPath = path.join(outputDir, "notulen.md");
      fs.writeFileSync(notulenMdPath, aiOutputs.notulen, "utf-8");
      resultFiles.notulenMd = notulenMdPath;

      const notulenPdfPath = path.join(outputDir, "notulen.pdf");
      try {
        options.onProgress?.({ stage: "generating_pdf" });
        await convertMarkdownToPdf(aiOutputs.notulen, notulenPdfPath);
        if (fs.existsSync(notulenPdfPath)) {
          resultFiles.notulenPdf = notulenPdfPath;
        }
      } catch (err: any) {
        console.warn("[Notulic Core] PDF export failed fallback:", err?.message || err);
      }
    }

    if (runTranskrip && transcriptText) {
      const transkripTxtPath = path.join(outputDir, "transkrip.txt");
      fs.writeFileSync(transkripTxtPath, transcriptText, "utf-8");
      resultFiles.transkripTxt = transkripTxtPath;
    }

    const localSubtitle = transcriptSegments.length > 0 ? segmentsToSrt(transcriptSegments) : "";
    if (runSubtitle && (localSubtitle || aiOutputs.subtitle)) {
      const subtitleSrtPath = path.join(outputDir, "subtitle.srt");
      fs.writeFileSync(subtitleSrtPath, localSubtitle || aiOutputs.subtitle, "utf-8");
      resultFiles.subtitleSrt = subtitleSrtPath;
    }

    // 7. Each detected slide/screen change is an AI visual context item and one PDF page.
    if (visualContextPaths.length > 0) {
      resultFiles.screenshotsDir = path.join(outputDir, "screenshots");
      const screenshotsPdf = path.join(outputDir, "screenshots_perubahan_slide.pdf");
      await createScreenshotPdf(visualContextPaths, screenshotsPdf, "Screenshot Perubahan Slide");
      resultFiles.screenshotsPdf = screenshotsPdf;
    }

    const durationSeconds = Math.round((Date.now() - startTime) / 1000);
    const modelUsed = options.modelName || getNotesModel();
    const notesCost = aiOutputs.usage ? calculateCost(modelUsed, aiOutputs.usage) : undefined;
    const totalUsage: TokenUsage = {
      promptTokens: sttUsage.promptTokens + visualUsage.promptTokens + (aiOutputs.usage?.promptTokens || 0),
      completionTokens: sttUsage.completionTokens + visualUsage.completionTokens + (aiOutputs.usage?.completionTokens || 0),
      totalTokens: sttUsage.totalTokens + visualUsage.totalTokens + (aiOutputs.usage?.totalTokens || 0),
    };
    const totalCostUsd = sttCostUsd + (notesCost?.totalCostUsd || 0);

    // 8. Save process.json
    const processLog = {
      timestamp: new Date().toISOString(),
      mediaPath,
      slidesPath: slidesPath || null,
      model: modelUsed,
      durationSeconds,
      stages: {
        stt: needTranscript
          ? {
              provider: sttProviderUsed,
              model: sttModelUsed,
              cacheHit: sttCacheHit,
              tokenUsage: sttUsage,
              costUsd: sttCostUsd,
              costKnown: sttCacheHit || !sttProviderUsed.includes("deepgram"),
            }
          : null,
        vision: visualAnalyzed
          ? { provider: "gemini", model: getVisionModel(), cacheHit: visualCacheHit, tokenUsage: visualUsage, costKnown: false }
          : null,
        notes: { model: modelUsed, tokenUsage: aiOutputs.usage || null, cost: notesCost || null },
      },
      tokenUsage: totalUsage,
      cost: { totalCostUsd },
      files: resultFiles
    };
    const processJsonPath = path.join(outputDir, "process.json");
    fs.writeFileSync(processJsonPath, JSON.stringify(processLog, null, 2), "utf-8");
    resultFiles.processJson = processJsonPath;
    options.onProgress?.({ stage: "completed" });

    return {
      success: true,
      recordingName,
      outputDir,
      files: resultFiles,
      tokenUsage: totalUsage,
      costUsd: {
        inputCostUsd: notesCost?.inputCostUsd || 0,
        outputCostUsd: notesCost?.outputCostUsd || 0,
        totalCostUsd,
      },
      durationSeconds
    };
  } catch (err: any) {
    const durationSeconds = Math.round((Date.now() - startTime) / 1000);
    return {
      success: false,
      recordingName,
      outputDir: options.outputDir || "",
      files: {},
      durationSeconds,
      error: err?.message || String(err)
    };
  } finally {
    cleanupSlides();
    releaseJob();
  }
}
