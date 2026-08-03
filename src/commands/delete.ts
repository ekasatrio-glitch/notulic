import chalk from "chalk";
import { deleteRecording, listRecordings } from "../services/recorder.js";

export function deleteCommand(name: string): void {
  const recordings = listRecordings();
  const recording = recordings.find((r) => r.name === name);

  if (!recording) {
    console.error(chalk.red(`\nError: Recording "${name}" not found.\n`));
    console.error("Available recordings:");
    recordings.forEach((r) => console.error(chalk.dim(`  - ${r.name}`)));
    console.log();
    process.exit(1);
  }

  const deleted = deleteRecording(name);
  if (deleted) {
    console.log(chalk.green(`\nRecording "${name}" deleted.\n`));
  } else {
    console.error(chalk.red(`\nError: Failed to delete "${name}".\n`));
    process.exit(1);
  }
}
