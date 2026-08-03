import chalk from "chalk";
import { listRecordings } from "../services/recorder.js";
import fs from "node:fs";

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}m ${secs}s`;
}

function formatFileSize(filePath: string): string {
  try {
    const stat = fs.statSync(filePath);
    const mb = stat.size / (1024 * 1024);
    return mb >= 1 ? `${mb.toFixed(1)} MB` : `${(stat.size / 1024).toFixed(0)} KB`;
  } catch {
    return "?";
  }
}

export function listCommand(): void {
  const recordings = listRecordings();

  if (recordings.length === 0) {
    console.log(chalk.yellow("\nNo recordings found."));
    console.log(chalk.dim("  Start recording: notulic record --name my-lecture\n"));
    return;
  }

  console.log(chalk.bold(`\nRecordings (${recordings.length}):\n`));

  recordings.forEach((r, i) => {
    const date = new Date(r.createdAt).toLocaleString("en-US");
    const size = formatFileSize(r.audioPath);
    const exists = fs.existsSync(r.audioPath);

    console.log(`  ${chalk.dim(`${i + 1}.`)} ${chalk.bold(r.name)}${!exists ? chalk.red(" [file missing]") : ""}`);
    console.log(`     Date:     ${chalk.dim(date)}`);
    if (r.duration) {
      console.log(`     Duration: ${chalk.dim(formatDuration(r.duration))}`);
    }
    console.log(`     Size:     ${chalk.dim(size)}`);
    console.log(`     Audio:    ${chalk.dim(r.audioPath)}`);
    if (r.slidesPath) {
      console.log(`     Slides:   ${chalk.dim(r.slidesPath)}`);
    }
    console.log();
  });
}
