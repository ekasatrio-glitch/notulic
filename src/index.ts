#!/usr/bin/env node

import { Command } from "commander";
import { recordCommand } from "./commands/record.js";
import { transcribeCommand } from "./commands/transcribe.js";
import { listCommand } from "./commands/list.js";
import { configCommand } from "./commands/config.js";
import { deleteCommand } from "./commands/delete.js";
import { interactiveMode } from "./commands/interactive.js";
import { botCommand } from "./commands/bot.js";

const program = new Command();


program
  .name("notulic")
  .description("CLI tool — record meetings, transcribe with AI, generate structured notes")
  .version("0.1.0");

program
  .command("record")
  .description("Record system audio (e.g., from Zoom/Google Meet)")
  .option("-n, --name <name>", "Name for this recording")
  .option("-s, --slides <path>", "Path to slides PDF for context")
  .option("--source <source>", "Audio source (use --list-sources to see options)")
  .option("--list-sources", "List available audio sources")
  .action((opts) => recordCommand(opts));

program
  .command("transcribe [audioFile]")
  .description("Transcribe audio/video file or YouTube URL link and generate structured notes using AI")
  .option("-s, --slides <path>", "Path to slides PDF for context")
  .option("-o, --output <path>", "Output directory path")
  .option("-l, --latest", "Use the most recent recording")
  .option("--link <url>", "YouTube or web link URL to process directly")
  .option("--video", "Download full video format (MP4) for links to preserve visual speaker & screen details")
  .option("--audio-only", "Download audio format (MP3) for links for fast & efficient processing")
  .option("--no-screenshots", "Do not extract slide screenshot images from video")
  .option("--no-notulen", "Do not generate minutes (notulen.md)")
  .option("--no-transkrip", "Do not generate dialogue transcript (transkrip.txt)")
  .option("--no-subtitle", "Do not generate subtitles (subtitle.srt)")
  .option("--outputs <types>", "Comma-separated list of outputs to generate: notulen, transkrip, subtitle")
  .option("--gdrive", "Upload output folder to Google Drive upon completion")
  .option("--ai-mode <mode>", "AI token optimization mode: standard, caveman, rtk", "standard")
  .action((audioFile, opts) => transcribeCommand(audioFile, opts));

program
  .command("list")
  .description("List all recordings")
  .action(() => listCommand());

program
  .command("delete <name>")
  .description("Delete a recording by name")
  .action((name) => deleteCommand(name));

program
  .command("bot <url>")
  .description("Run headless bot to join a meeting link and record automatically")
  .option("-d, --duration <minutes>", "Max recording duration in minutes", "60")
  .action((url, opts) => botCommand(url, opts));

program
  .command("config <action> [keyValue]")
  .description("Manage configuration (set/get)")
  .addHelpText(
    "after",
    `
Examples:
  notulic config set GEMINI_API_KEY=your_key
  notulic config set LANGUAGE=id
  notulic config get
  notulic config get GEMINI_API_KEY`,
  )
  .action((action, keyValue) => configCommand(action, keyValue));

if (process.argv.length === 2) {
  interactiveMode().catch(err => {
    console.error(err);
    process.exit(1);
  });
} else {
  program.parse();
}
