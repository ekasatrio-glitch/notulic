import path from "node:path";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import os from "node:os";
import chalk from "chalk";

const VIDEO_EXTENSIONS = new Set([
  ".mp4",
  ".m4v",
  ".mov",
  ".mkv",
  ".avi",
  ".webm",
  ".wmv",
  ".flv",
  ".3gp",
  ".3g2",
]);

const AUDIO_EXTENSIONS = new Set([
  ".wav",
  ".mp3",
  ".m4a",
  ".aac",
  ".ogg",
  ".flac",
  ".opus",
]);

export function isVideoFile(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return VIDEO_EXTENSIONS.has(ext);
}

export function isAudioFile(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return AUDIO_EXTENSIONS.has(ext);
}

export function getMediaKind(filePath: string): "audio" | "video" {
  return isVideoFile(filePath) ? "video" : "audio";
}

export function getMediaDuration(filePath: string): number {
  try {
    const res = execFileSync("ffprobe", [
      "-v", "error",
      "-show_entries", "format=duration",
      "-of", "default=noprint_wrappers=1:nokey=1",
      filePath
    ], { encoding: "utf-8" }).trim();
    return parseFloat(res) || 0;
  } catch {
    return 0;
  }
}

/**
 * Optimizes long videos for AI context window limits by tuning framerate and resolution
 * while preserving all visual slides, on-screen text, diagrams, and full audio track.
 */
export function prepareVideoForAi(mediaPath: string): { videoPath: string; cleanup: () => void } {
  if (!isVideoFile(mediaPath)) {
    return { videoPath: mediaPath, cleanup: () => {} };
  }

  const duration = getMediaDuration(mediaPath);
  const sizeMb = fs.statSync(mediaPath).size / (1024 * 1024);

  // Target max 600 frames so total video tokens stay under ~150,000 tokens (well within Gemini Flash limit)
  const targetFrames = 600;
  const targetFps = duration > 0 ? Math.min(0.5, Math.max(0.2, targetFrames / duration)) : 0.2;

  // Optimize whenever video is long (> 10 mins) or file size > 40 MB
  if (duration > 600 || sizeMb > 40) {
    const optimizedDir = path.join(process.cwd(), "data", "downloads", "optimized");
    fs.mkdirSync(optimizedDir, { recursive: true });

    const baseName = path.basename(mediaPath, path.extname(mediaPath));
    const optimizedPath = path.join(optimizedDir, `${baseName}_optimized_720p_${targetFps.toFixed(4)}.mp4`);

    if (fs.existsSync(optimizedPath)) {
      console.log(chalk.green(`  Using cached optimized video: ${optimizedPath}`));
      return { videoPath: optimizedPath, cleanup: () => {} };
    }

    console.log(chalk.cyan(`  Optimizing video stream for AI context limit (720p, ${targetFps.toFixed(4)} fps, high-quality audio)...`));
    try {
      execFileSync("ffmpeg", [
        "-y",
        "-i", mediaPath,
        "-vf", `scale=-2:720,fps=${targetFps.toFixed(4)}`,
        "-pix_fmt", "yuv420p",
        "-c:v", "libx264",
        "-crf", "28",
        "-preset", "ultrafast",
        "-c:a", "aac",
        "-b:a", "192k",
        "-max_muxing_queue_size", "1024",
        optimizedPath
      ], { stdio: "ignore" });

      return {
        videoPath: optimizedPath,
        cleanup: () => {} // Keep the file cached on disk
      };
    } catch (err) {
      console.error("Video AI optimization failed, falling back to original:", err);
    }
  }

  return { videoPath: mediaPath, cleanup: () => {} };
}
