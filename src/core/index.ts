import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { generateAllOutputs, generateNotulenFromTranscript, type GenerateAllOutputsResult } from "../services/ai.js";
import { isUrl, downloadMediaFromUrl } from "../utils/downloader.js";
import { convertMarkdownToPdf } from "../utils/pdfConverter.js";
import { createScreenshotPdf } from "../utils/screenshotPdf.js";
import { isVideoFile } from "../utils/media.js";
import { calculateCost } from "../utils/pricing.js";
import { getApiKey, getModelName } from "../utils/config.js";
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
}

const MAX_INPUT_BYTES = 10 * 1024 ** 3;
const MIN_FREE_BYTES_FOR_LARGE_MEDIA = 12 * 1024 ** 3;

function preflightLargeMedia(mediaPath: string): void {
  const size = fs.statSync(mediaPath).size;
  if (size > MAX_INPUT_BYTES) throw new Error("Input exceeds Notulic's supported 10 GB maximum.");
  if (size >= 1024 ** 3) {
    const free = execFileSync("df", ["-Pk", path.dirname(mediaPath)], { encoding: "utf8" }).trim().split("\n").at(-1)?.trim().split(/\s+/)[3];
    if (!free || Number(free) * 1024 < MIN_FREE_BYTES_FOR_LARGE_MEDIA) {
      throw new Error("Insufficient free disk for large-media processing. At least 12 GB free is required.");
    }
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

  if (!apiKey) {
    return {
      success: false,
      requiresApiKey: true,
      recordingName: "unknown",
      outputDir: options.outputDir || "",
      files: {},
      durationSeconds: 0,
      error: "GEMINI_API_KEY_REQUIRED: Please request the user or environment for a valid GEMINI_API_KEY before processing."
    };
  }

  let mediaPath: string;
  let recordingName = "notulic_session";

  try {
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
    let cleanupSlides = () => {};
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
    const notesFromTranscript = options.notesFromTranscript !== false && runTranskrip;
    let aiOutputs: GenerateAllOutputsResult = (!notesFromTranscript && runNotulen) || runSubtitle
      ? await generateAllOutputs(
          apiKey,
          mediaPath,
          slidesPath,
          { notulen: !notesFromTranscript && runNotulen, transkrip: false, subtitle: runSubtitle },
          { aiMode: options.aiMode, visualContext: options.visualContext || "video_frames" }
        )
      : { notulen: "", transkrip: "", subtitle: "" };

    let transcriptText = "";
    if (runTranskrip) {
      const chunkMinutes = options.transcriptChunkMinutes ?? 15;
      const chunks = splitAudioForTranscript(mediaPath, chunkMinutes);
      try {
        const transcriptParts: string[] = [];
        for (let index = 0; index < chunks.files.length; index += 1) {
          console.log(`[Notulic Core] Transcribing part ${index + 1}/${chunks.files.length}...`);
          const part = await generateAllOutputs(
            apiKey,
            chunks.files[index],
            undefined,
            { notulen: false, transkrip: true, subtitle: false },
            { aiMode: options.aiMode }
          );
          transcriptParts.push(part.transkrip.trim());
        }
        transcriptText = transcriptParts.filter(Boolean).join("\n\n");
      } finally {
        fs.rmSync(chunks.dir, { recursive: true, force: true });
      }
    }

    // Screenshot output doubles as bounded visual context for transcript-first notes.
    // This runs only when the user explicitly enabled screenshots.
    const isVideo = isVideoFile(mediaPath);
    const allowScreenshots = options.extractScreenshots === true;
    const visualContextPaths = isVideo && allowScreenshots
      ? extractVisualContextFrames(mediaPath, outputDir, options.screenshotSceneThreshold ?? 0.12)
      : [];

    if (runNotulen && notesFromTranscript) {
      aiOutputs.notulen = await generateNotulenFromTranscript(
        apiKey,
        transcriptText,
        slidesPath,
        { aiMode: options.aiMode, visualContextPaths }
      );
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

    if (runSubtitle && aiOutputs.subtitle) {
      const subtitleSrtPath = path.join(outputDir, "subtitle.srt");
      fs.writeFileSync(subtitleSrtPath, aiOutputs.subtitle, "utf-8");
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
    const modelUsed = options.modelName || getModelName();
    const cost = aiOutputs.usage ? calculateCost(modelUsed, aiOutputs.usage) : undefined;

    // 8. Save process.json
    const processLog = {
      timestamp: new Date().toISOString(),
      mediaPath,
      slidesPath: slidesPath || null,
      model: modelUsed,
      durationSeconds,
      tokenUsage: aiOutputs.usage || null,
      cost: cost || null,
      files: resultFiles
    };
    const processJsonPath = path.join(outputDir, "process.json");
    fs.writeFileSync(processJsonPath, JSON.stringify(processLog, null, 2), "utf-8");
    resultFiles.processJson = processJsonPath;

    return {
      success: true,
      recordingName,
      outputDir,
      files: resultFiles,
      tokenUsage: aiOutputs.usage,
      costUsd: cost ? {
        inputCostUsd: cost.inputCostUsd,
        outputCostUsd: cost.outputCostUsd,
        totalCostUsd: cost.totalCostUsd
      } : undefined,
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
  }
}
