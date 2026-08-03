import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getConfigDir, getResourceLimits } from "./config.js";

function cacheRoot(): string {
  return process.env.NOTULIC_CACHE_DIR || path.join(getConfigDir(), "cache");
}

export function hashFile(filePath: string): string {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(filePath, "r");
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    while (true) {
      const bytes = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (bytes === 0) break;
      hash.update(buffer.subarray(0, bytes));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

export function getTranscriptCacheDir(sourceHash: string, provider: string, model: string, chunkMinutes: number): string {
  const key = crypto.createHash("sha256").update(`${sourceHash}:${provider}:${model}:${chunkMinutes}`).digest("hex");
  const dir = path.join(cacheRoot(), "transcripts", key);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

export function getVisualCacheFile(filePaths: string[], model: string, promptVersion: string): string {
  const hash = crypto.createHash("sha256").update(`${model}:${promptVersion}`);
  for (const filePath of filePaths) hash.update(`:${hashFile(filePath)}`);
  const dir = path.join(cacheRoot(), "visual-context");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return path.join(dir, `${hash.digest("hex")}.json`);
}

function directorySize(root: string): number {
  if (!fs.existsSync(root)) return 0;
  return fs.readdirSync(root, { withFileTypes: true }).reduce((total, entry) => {
    const target = path.join(root, entry.name);
    try {
      return total + (entry.isDirectory() ? directorySize(target) : fs.statSync(target).size);
    } catch {
      return total;
    }
  }, 0);
}

export function pruneCache(): void {
  const root = cacheRoot();
  if (!fs.existsSync(root)) return;
  const { cacheMaxGb, cacheTtlDays } = getResourceLimits();
  const cutoff = Date.now() - cacheTtlDays * 86400_000;
  const entries = fs.readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => path.join(entry.parentPath, entry.name));
  for (const file of entries) {
    try {
      if (fs.statSync(file).mtimeMs < cutoff) fs.rmSync(file, { force: true });
    } catch {}
  }
  if (directorySize(root) <= cacheMaxGb * 1024 ** 3) return;
  const remaining = entries.filter(fs.existsSync).sort((a, b) => fs.statSync(a).mtimeMs - fs.statSync(b).mtimeMs);
  for (const file of remaining) {
    fs.rmSync(file, { force: true });
    if (directorySize(root) <= cacheMaxGb * 1024 ** 3) break;
  }
}
