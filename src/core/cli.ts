#!/usr/bin/env node

import { Command } from "commander";
import { processNotulicMedia, type NotulicCoreOptions } from "./index.js";
import type { AiOptimizationMode } from "../services/aiOptimizer.js";

const program = new Command();

program
  .name("notulic-core")
  .description("Notulic Core Engine - Headless execution CLI for Hermes Agent & Server Automation")
  .version("0.1.0")
  .requiredOption("-i, --input <path_or_url>", "Input video/audio file path or web/YouTube link")
  .option("-s, --slides <path>", "Path to slides PDF file")
  .option("-o, --output <dir>", "Output directory path")
  .option("-k, --api-key <key>", "Gemini API Key (overrides env GEMINI_API_KEY)")
  .option("-m, --model <name>", "Gemini model name (default: gemini-flash-latest)")
  .option("--ai-mode <mode>", "AI token optimization mode: standard, caveman, rtk", "standard")
  .option("--notes-from-media", "Use a second full-media pass for notes (default builds notes from transcript to save tokens)")
  .option("--chunk-minutes <minutes>", "Minutes per audio chunk for robust transcripts", "15")
  .option("--no-screenshots", "Disable visual slide screenshot extraction")
  .option("--no-notulen", "Disable Markdown/PDF minutes generation")
  .option("--no-transkrip", "Disable dialogue transcript generation")
  .option("--no-subtitle", "Disable SRT subtitle generation")
  .option("--json", "Output execution result in JSON format to stdout for agent parsing")
  .action(async (opts) => {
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
      outputs: {
        notulen: opts.notulen !== false,
        transkrip: opts.transkrip !== false,
        subtitle: opts.subtitle !== false,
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
