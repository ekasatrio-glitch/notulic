import fs from "node:fs";
import path from "node:path";
import { getOutputsDir } from "../utils/config.js";

/**
 * Save transcription result as markdown file.
 * Returns the output file path.
 */
export function saveOutput(
  content: string,
  name: string,
  outputPath?: string,
): string {
  if (outputPath) {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, content, "utf-8");
    return outputPath;
  }

  const dir = getOutputsDir();
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `${name}_${timestamp}.md`;
  const filePath = path.join(dir, filename);

  fs.writeFileSync(filePath, content, "utf-8");
  return filePath;
}
