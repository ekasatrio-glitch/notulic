import fs from "node:fs";
import path from "node:path";
import chalk from "chalk";
import ora from "ora";
import { generateAllOutputs } from "../services/ai.js";
import { getOutputsDir, getApiKey, getConfigDir, getModelName } from "../utils/config.js";
import { calculateCost, formatUsd } from "../utils/pricing.js";
import { getLatestRecording } from "../services/recorder.js";
import { isVideoFile } from "../utils/media.js";
import { isUrl, downloadMediaFromUrl } from "../utils/downloader.js";
import { uploadFolderToDrive, getGDriveConfig } from "../services/gdrive.js";
import type { AiOptimizationMode } from "../services/aiOptimizer.js";

interface TranscribeCommandOptions {
  slides?: string;
  output?: string;
  latest?: boolean;
  notulen?: boolean;
  transkrip?: boolean;
  subtitle?: boolean;
  outputs?: string;
  link?: string;
  screenshots?: boolean;
  video?: boolean;
  audioOnly?: boolean;
  gdrive?: boolean;
  aiMode?: AiOptimizationMode;
}

export async function transcribeCommand(
  audioFile: string | undefined,
  options: TranscribeCommandOptions,
): Promise<void> {
  const apiKey = getApiKey();
  if (!apiKey) {
    console.error(chalk.red("Error: GEMINI_API_KEY not set.\n"));
    console.error("Set it via one of:");
    console.error(chalk.dim("  1. notulic config set GEMINI_API_KEY=your_key"));
    console.error(chalk.dim("  2. Environment variable: export GEMINI_API_KEY=your_key"));
    console.error(chalk.dim("  3. .env file in current directory\n"));
    process.exit(1);
  }

  // Resolve media file
  let audioPath: string;
  let slidesPath = options.slides;
  let recordingName = "transcription";

  const targetInput = options.link || audioFile;

  if (targetInput && isUrl(targetInput)) {
    const shouldDownloadVideo = options.audioOnly !== true;
    console.log(chalk.cyan(`\nProcessing Web/YouTube Link: ${targetInput} (${shouldDownloadVideo ? "Video MP4 (Visual analysis)" : "Audio MP3"})`));
    const downloadRes = await downloadMediaFromUrl(targetInput, {
      downloadVideo: shouldDownloadVideo,
    });
    audioPath = downloadRes.filePath;
    recordingName = downloadRes.title;
  } else if (options.latest) {
    const latest = getLatestRecording();
    if (!latest) {
      console.error(chalk.red("Error: No recordings found."));
      console.error(chalk.dim("  Record first: notulic record --name my-lecture\n"));
      process.exit(1);
    }
    audioPath = latest.audioPath;
    slidesPath = slidesPath || latest.slidesPath;
    recordingName = latest.name;
    console.log(chalk.dim(`Using latest recording: ${latest.name}`));
  } else if (audioFile) {
    audioPath = path.resolve(audioFile);
    recordingName = path.basename(audioFile, path.extname(audioFile));
  } else {
    console.error(chalk.red("Error: Specify an audio/video file, YouTube link, or use --latest\n"));
    console.error("Usage:");
    console.error(chalk.dim("  notulic transcribe https://www.youtube.com/watch?v=UNTM_eaBito --slides slides.pdf"));
    console.error(chalk.dim("  notulic transcribe recording.wav --slides slides.pdf"));
    console.error(chalk.dim("  notulic transcribe ./meeting-observed.mp4 --no-screenshots"));
    console.error(chalk.dim("  notulic transcribe --latest\n"));
    process.exit(1);
  }

  // Validate files exist
  if (!fs.existsSync(audioPath)) {
    console.error(chalk.red(`Error: Media file not found: ${audioPath}\n`));
    process.exit(1);
  }
  if (slidesPath && !fs.existsSync(slidesPath)) {
    console.error(chalk.red(`Error: Slides file not found: ${slidesPath}\n`));
    process.exit(1);
  }

  // Parse outputs selection (token-saving optimization)
  let runNotulen = options.notulen !== false;
  let runTranskrip = options.transkrip !== false;
  let runSubtitle = options.subtitle !== false;

  if (options.outputs) {
    const selected = options.outputs.split(",").map((s) => s.trim().toLowerCase());
    runNotulen = selected.includes("notulen") || selected.includes("minutes");
    runTranskrip = selected.includes("transkrip") || selected.includes("transcript");
    runSubtitle = selected.includes("subtitle") || selected.includes("subtitles");
  }

  if (!runNotulen && !runTranskrip && !runSubtitle) {
    console.error(chalk.red("Error: No outputs selected for generation.\n"));
    process.exit(1);
  }

  // Show info
  const audioSize = (fs.statSync(audioPath).size / (1024 * 1024)).toFixed(1);
  const mediaKind = isVideoFile(audioPath) ? "Video" : "Audio";
  console.log(chalk.bold("\nTranscribing...\n"));
  console.log(`  ${mediaKind}: ${chalk.dim(audioPath)} (${audioSize} MB)`);
  if (slidesPath) {
    console.log(`  Slides: ${chalk.dim(slidesPath)}`);
  }
  
  const outputChoicesList: string[] = [];
  if (runNotulen) outputChoicesList.push("Minutes (Notulen)");
  if (runTranskrip) outputChoicesList.push("Transcript (Transkrip)");
  if (runSubtitle) outputChoicesList.push("Subtitles (Subtitle)");
  console.log(`  Generating: ${chalk.cyan(outputChoicesList.join(", "))}`);
  console.log();

  const spinner = ora("Uploading & processing with AI...").start();
  const startTime = Date.now();

  // Update spinner with elapsed time
  const timerInterval = setInterval(() => {
    const elapsed = Math.round((Date.now() - startTime) / 1000);
    spinner.text = `Processing with AI... (${elapsed}s)`;
  }, 1000);

  try {
    spinner.text = "Generating outputs with AI (combined)...";
    const outputs = await generateAllOutputs(apiKey, audioPath, slidesPath, {
      notulen: runNotulen,
      transkrip: runTranskrip,
      subtitle: runSubtitle
    }, { aiMode: options.aiMode });

    const resultNotulen = outputs.notulen;
    const resultTranscript = outputs.transkrip;
    const resultSubtitle = outputs.subtitle;

    clearInterval(timerInterval);
    const elapsed = Math.round((Date.now() - startTime) / 1000);

    spinner.text = "Saving outputs...";
    
    // Determine output directory
    let outputDir: string;
    if (options.output) {
      outputDir = path.resolve(options.output);
    } else {
      const baseOutputDir = getOutputsDir();
      const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
      outputDir = path.join(baseOutputDir, `${recordingName}_${timestamp}`);
    }

    fs.mkdirSync(outputDir, { recursive: true });

    if (runNotulen) {
      const notulenPath = path.join(outputDir, "notulen.md");
      fs.writeFileSync(notulenPath, resultNotulen, "utf-8");
      try {
        const { convertMarkdownToPdf } = await import("../utils/pdfConverter.js");
        await convertMarkdownToPdf(resultNotulen, path.join(outputDir, "notulen.pdf"));
      } catch (err: any) {
        console.error("PDF export warning:", err.message || err);
      }
    }
    if (runTranskrip) {
      const transkripPath = path.join(outputDir, "transkrip.txt");
      fs.writeFileSync(transkripPath, resultTranscript, "utf-8");
    }
    if (runSubtitle) {
      const subtitlePath = path.join(outputDir, "subtitle.srt");
      fs.writeFileSync(subtitlePath, resultSubtitle, "utf-8");
    }

    const isVideo = isVideoFile(audioPath);
    const allowScreenshots = options.screenshots !== false;
    if (isVideo && allowScreenshots) {
      spinner.text = "Extracting screenshots...";
      const screenshotsDir = path.join(outputDir, "screenshots");
      fs.mkdirSync(screenshotsDir, { recursive: true });
      try {
        const { execFileSync } = await import("node:child_process");
        // Secure execution using parameter array (immunizes from shell command injection)
        execFileSync("ffmpeg", [
          "-y",
          "-i", audioPath,
          "-vf", "fps=1/60",
          path.join(screenshotsDir, "time_%03d.jpg")
        ], { stdio: "ignore" });
      } catch (err) {
        console.error("Screenshot extraction failed:", err);
      }
    } else if (isVideo && !allowScreenshots) {
      console.log(chalk.dim("  Skipped slide screenshot extraction (--no-screenshots)"));
    }

    // Save process log to outputDir
    const processLog = {
      timestamp: new Date().toISOString(),
      mediaPath: audioPath,
      mediaSizeMb: Number(audioSize),
      slidesPath: slidesPath || null,
      model: getModelName(),
      durationSeconds: elapsed,
      targets: {
        notulen: runNotulen,
        transkrip: runTranskrip,
        subtitle: runSubtitle
      },
      tokenUsage: outputs.usage || {
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0
      },
      cost: outputs.usage
        ? calculateCost(getModelName(), outputs.usage)
        : null
    };
    fs.writeFileSync(path.join(outputDir, "process.json"), JSON.stringify(processLog, null, 2), "utf-8");

    // Append to global process.log
    try {
      const globalLogPath = path.join(getConfigDir(), "process.log");
      const costStr = processLog.cost ? ` | Cost: ${formatUsd(processLog.cost.totalCostUsd)}` : "";
      const logLine = `[${processLog.timestamp}] Name: ${recordingName} | Media: ${audioPath} (${audioSize} MB) | Model: ${processLog.model} | Duration: ${elapsed}s | In Token: ${processLog.tokenUsage.promptTokens} | Out Token: ${processLog.tokenUsage.completionTokens} | Total Token: ${processLog.tokenUsage.totalTokens}${costStr}\n`;
      fs.appendFileSync(globalLogPath, logLine, "utf-8");
    } catch (err) {
      // ignore
    }

    spinner.succeed(`Done! (${elapsed}s)`);
    console.log(chalk.green(`\nOutputs saved in folder: ${chalk.bold(outputDir)}\n`));
    if (runNotulen) {
      console.log(`  - Notulen (Markdown):   ${chalk.dim(path.join(outputDir, "notulen.md"))}`);
      console.log(`  - Notulen (Formal PDF): ${chalk.dim(path.join(outputDir, "notulen.pdf"))}`);
    }
    if (runTranskrip) console.log(`  - Transkrip: ${chalk.dim(path.join(outputDir, "transkrip.txt"))}`);
    if (runSubtitle) console.log(`  - Subtitle: ${chalk.dim(path.join(outputDir, "subtitle.srt"))}`);
    if (isVideo) {
      console.log(`  - Screenshots: ${chalk.dim(path.join(outputDir, "screenshots/"))}`);
    }
    console.log();

    if (outputs.usage) {
      const cost = calculateCost(getModelName(), outputs.usage);
      console.log(chalk.bold("Token Usage:"));
      console.log(`  - Input (prompt):     ${chalk.yellow(outputs.usage.promptTokens.toLocaleString())}`);
      console.log(`  - Output (response):  ${chalk.yellow(outputs.usage.completionTokens.toLocaleString())}`);
      console.log(`  - Total:              ${chalk.yellow(outputs.usage.totalTokens.toLocaleString())}`);
      console.log(chalk.bold("Estimated Cost:"));
      console.log(`  - Input:              ${chalk.cyan(formatUsd(cost.inputCostUsd))}`);
      console.log(`  - Output:             ${chalk.cyan(formatUsd(cost.outputCostUsd))}`);
      console.log(`  - Total:              ${chalk.cyan(chalk.bold(formatUsd(cost.totalCostUsd)))}`);
      console.log(`  ${chalk.dim(`(rates: $${cost.ratePerMInputUsd}/$${cost.ratePerMOutputUsd} per 1M tokens)`)}`);
      console.log();
    }

    // Google Drive upload if requested or autoUpload is configured
    const gdriveCfg = getGDriveConfig();
    if (options.gdrive || gdriveCfg.autoUpload) {
      const uploadRes = await uploadFolderToDrive(outputDir, recordingName);
      if (uploadRes.success) {
        console.log(chalk.green(`  Google Drive: ${uploadRes.message}\n`));
      } else {
        console.log(chalk.yellow(`  Google Drive Note: ${uploadRes.message}\n`));
      }
    }

    // Update metadata if it exists
    const metaPath = audioPath.replace(/\.[^/.]+$/, ".json");
    if (fs.existsSync(metaPath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, "utf-8"));
        meta.transcribed = true;
        meta.outputPath = outputDir;
        if (outputs.usage) {
          meta.tokenUsage = outputs.usage;
          meta.cost = calculateCost(getModelName(), outputs.usage);
        }
        fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
      } catch {}
    }
    process.exit(0);
  } catch (err: unknown) {
    clearInterval(timerInterval);
    spinner.fail("Transcription failed");
    const message = err instanceof Error ? err.message : String(err);
    console.error(chalk.red(`\nError: ${message}\n`));

    if (message.includes("API_KEY") || message.includes("401") || message.includes("403")) {
      console.error(chalk.dim("Check your GEMINI_API_KEY or configured API settings are valid."));
    } else if (message.includes("too large") || message.includes("size") || message.includes("413")) {
      console.error(chalk.dim("Audio file may be too large. Try a shorter recording or compress it."));
    } else if (message.includes("429") || message.includes("quota")) {
      console.error(chalk.dim("Rate limited. Wait a moment and try again."));
    } else if (message.includes("ENOTFOUND") || message.includes("ECONNREFUSED")) {
      console.error(chalk.dim("Network error. Check your connection to the configured endpoint."));
    }
    process.exit(1);
  }
}
