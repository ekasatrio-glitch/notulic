#!/usr/bin/env node

import { Command } from "commander";
import { processNotulicMedia, type NotulicCoreOptions } from "./index.js";
import type { AiOptimizationMode } from "../services/aiOptimizer.js";
import {
  getDeepgramApiKey, getDeepgramLanguage, getDeepgramModel,
  getNotesApiKey, getNotesBaseUrl, getNotesModel, getResourceLimits,
  getSttApiKey, getSttBaseUrl, getSttModel, getSttProvider,
  getVisionApiKey, getVisionBaseUrl, getVisionModel,
} from "../utils/config.js";
import { spawnSync } from "node:child_process";

const program = new Command();

program.command("doctor").description("Check efficient VPS provider and resource configuration").action(() => {
  const ffmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;
  let sttModel = "";
  let sttError = "";
  try { sttModel = getSttModel(); } catch (error: any) { sttError = error.message; }
  const limits = getResourceLimits();
  console.log(`ffmpeg          : ${ffmpeg ? "OK" : "MISSING"}`);
  console.log(`STT provider     : ${getSttProvider()}`);
  console.log(`STT endpoint     : ${getSttBaseUrl()}`);
  console.log(`STT model        : ${sttModel || `ERROR: ${sttError}`}`);
  console.log(`STT API key      : ${getSttApiKey() ? "configured" : "missing"}`);
  console.log(`Deepgram fallback: ${getDeepgramApiKey() ? `${getDeepgramModel()} / ${getDeepgramLanguage()}` : "disabled"}`);
  console.log(`Vision provider  : Gemini ${getVisionModel()}`);
  console.log(`Vision endpoint  : ${getVisionBaseUrl() || "Gemini direct"}`);
  console.log(`Vision API key   : ${getVisionApiKey() ? "configured" : "missing"}`);
  console.log(`Notes endpoint   : ${getNotesBaseUrl() || "Gemini direct"}`);
  console.log(`Notes model      : ${getNotesModel()}`);
  console.log(`Notes API key    : ${getNotesApiKey() ? "configured" : "missing"}`);
  console.log(`Cache limit      : ${limits.cacheMaxGb} GB / ${limits.cacheTtlDays} days`);
  console.log(`Minimum free disk: ${limits.minFreeDiskGb} GB`);
  if (!ffmpeg || sttError || !getSttApiKey() || !getNotesApiKey()) process.exitCode = 1;
});

program
  .name("notulic-core")
  .description("Notulic Core Engine - Headless execution CLI for Hermes Agent & Server Automation")
  .version("0.1.0")
  .option("-i, --input <path_or_url>", "Input video/audio file path or web/YouTube link")
  .option("-s, --slides <path>", "Path to slides PDF file")
  .option("-o, --output <dir>", "Output directory path")
  .option("-k, --api-key <key>", "Gemini API Key (overrides env GEMINI_API_KEY)")
  .option("-m, --model <name>", "Notes model override")
  .option("--stt-provider <provider>", "Speech-to-text provider: xai or gemini")
  .option("--stt-model <name>", "Gemini STT model override (xAI STT has no model parameter)")
  .option("--notes-base-url <url>", "OpenAI-compatible notes endpoint (xAI/9Router)")
  .option("--notes-model <name>", "Text-only notes model")
  .option("--ai-mode <mode>", "AI token optimization mode: standard, caveman, rtk", "standard")
  .option("--notes-from-media", "Use a second full-media pass for notes (default builds notes from transcript to save tokens)")
  .option("--chunk-minutes <minutes>", "Minutes per audio chunk for robust transcripts", "15")
  .option("--no-screenshots", "Disable visual slide screenshot extraction")
  .option("--no-notulen", "Disable Markdown/PDF minutes generation")
  .option("--no-transkrip", "Disable dialogue transcript generation")
  .option("--subtitle", "Generate SRT locally when STT timestamps are available")
  .option("--json", "Output execution result in JSON format to stdout for agent parsing")
  .action(async (opts) => {
    if (!opts.input) {
      console.error("Error: --input is required when processing media. Run 'notulic-core doctor' for diagnostics.");
      process.exit(1);
    }
    if (opts.sttProvider) process.env.STT_PROVIDER = opts.sttProvider;
    if (opts.sttModel) process.env.STT_MODEL = opts.sttModel;
    if (opts.notesBaseUrl) process.env.NOTES_BASE_URL = opts.notesBaseUrl;
    if (opts.notesModel) process.env.NOTES_MODEL = opts.notesModel;

    const isJsonMode = opts.json === true;
    // JSON mode is machine-readable: retain progress logs on stderr only.
    const stdoutLog = console.log.bind(console);
    if (isJsonMode) console.log = console.error.bind(console);

    if (!isJsonMode) {
      console.log(`[Notulic Core] Processing input: ${opts.input}`);
    }

    const coreOptions: NotulicCoreOptions = {
      input: opts.input,
      slides: opts.slides,
      outputDir: opts.output,
      apiKey: opts.apiKey,
      modelName: opts.model,
      aiMode: opts.aiMode as AiOptimizationMode,
      notesFromTranscript: opts.notesFromMedia !== true,
      transcriptChunkMinutes: Number(opts.chunkMinutes),
      extractScreenshots: opts.screenshots !== false,
      includeSubtitle: opts.subtitle === true,
      outputs: {
        notulen: opts.notulen !== false,
        transkrip: opts.transkrip !== false,
        subtitle: opts.subtitle === true,
      }
    };

    const result = await processNotulicMedia(coreOptions);

    if (isJsonMode) {
      stdoutLog(JSON.stringify(result, null, 2));
    } else {
      if (result.success) {
        console.log(`\n✅ Success! Deliverables saved in: ${result.outputDir}`);
        console.log(`   - Notulen (Markdown): ${result.files.notulenMd || "N/A"}`);
        console.log(`   - Notulen (Formal PDF): ${result.files.notulenPdf || "N/A"}`);
        console.log(`   - Transkrip: ${result.files.transkripTxt || "N/A"}`);
        console.log(`   - Subtitle: ${result.files.subtitleSrt || "N/A"}`);
        console.log(`   - Screenshots: ${result.files.screenshotsDir || "N/A"}`);
        console.log(`   - Duration: ${result.durationSeconds}s\n`);
      } else {
        console.error(`\n❌ Error: ${result.error}\n`);
        process.exit(1);
      }
    }
  });

program.parse();
