import chalk from "chalk";
import { Recorder } from "../services/recorder.js";
import { checkFfmpeg, listAudioSources } from "../utils/ffmpeg.js";

interface RecordOptions {
  name?: string;
  slides?: string;
  source?: string;
  listSources?: boolean;
  autoTranscribe?: boolean;
  mode?: "audio" | "video";
}

export async function recordCommand(options: RecordOptions): Promise<void> {
  // List audio sources mode
  if (options.listSources) {
    console.log(chalk.bold("\nAvailable Audio Sources:\n"));
    const sources = listAudioSources();
    if (sources.length === 0) {
      console.log(chalk.yellow("  No audio sources found."));
      console.log(chalk.dim("  Make sure PulseAudio/PipeWire is running.\n"));
    } else {
      sources.forEach((s) => console.log(`  ${s}`));
      console.log();
    }
    return;
  }

  if (!options.name) {
    console.error(chalk.red("Error: --name is required when recording.\n"));
    console.error(chalk.dim("  notulic record --name my-lecture\n"));
    process.exit(1);
  }

  // Check ffmpeg
  if (!checkFfmpeg()) {
    console.error(chalk.red("Error: ffmpeg not found. Install it first:"));
    console.error(chalk.dim("  Ubuntu/Debian: sudo apt install ffmpeg"));
    console.error(chalk.dim("  macOS: brew install ffmpeg"));
    console.error(chalk.dim("  Windows: https://ffmpeg.org/download.html\n"));
    process.exit(1);
  }

  const recorder = new Recorder();
  const outputPath = recorder.start(options.name, options.slides, options.source, options.mode);

  console.log(chalk.green("\nRecording started!\n"));
  console.log(`  Name:   ${chalk.bold(options.name)}`);
  console.log(`  Output: ${chalk.dim(outputPath)}`);
  if (options.slides) {
    console.log(`  Slides: ${chalk.dim(options.slides)}`);
  }
  if (options.source) {
    console.log(`  Source: ${chalk.dim(options.source)}`);
  }
  console.log(chalk.yellow("\n  Press Ctrl+C to stop recording.\n"));

  // Live elapsed timer
  const timerInterval = setInterval(() => {
    const secs = recorder.getDuration();
    const mm = String(Math.floor(secs / 60)).padStart(2, "0");
    const ss = String(secs % 60).padStart(2, "0");
    process.stdout.write(`\r  Time: ${chalk.bold(`${mm}:${ss}`)}  `);
  }, 1000);

  // Handle Ctrl+C
  const handleStop = async () => {
    clearInterval(timerInterval);
    console.log(chalk.yellow("\n\nStopping recording..."));
    await recorder.stop();
    const duration = recorder.getDuration();
    const mins = Math.floor(duration / 60);
    const secs = duration % 60;
    console.log(chalk.green(`Recording saved! Duration: ${mins}m ${secs}s`));
    console.log(chalk.dim(`   File: ${outputPath}`));
    
    if (options.autoTranscribe) {
      console.log(chalk.bold("\nAuto-transcribing..."));
      const { transcribeCommand } = await import("./transcribe.js");
      await transcribeCommand(outputPath, { slides: options.slides });
    } else {
      console.log(
        chalk.cyan(`\n   Next: notulic transcribe --latest${options.slides ? ` --slides ${options.slides}` : ""}\n`),
      );
    }
    
    process.exit(0);
  };

  process.on("SIGINT", handleStop);
  process.on("SIGTERM", handleStop);

  // Keep process alive
  await new Promise(() => {});
}
