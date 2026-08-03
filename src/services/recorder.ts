import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { getRecordingsDir } from "../utils/config.js";
import { detectMonitorSource } from "../utils/ffmpeg.js";
import type { RecordingMeta } from "../types.js";

export class Recorder {
  private process: ChildProcess | null = null;
  private startTime = 0;
  private outputPath = "";

  /**
   * Start recording system audio via ffmpeg.
   * Returns the output file path.
   */
  start(name: string, slidesPath?: string, source?: string, mode: "audio" | "video" = "audio"): string {
    const recordingsDir = getRecordingsDir();
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const ext = mode === "video" ? ".mp4" : ".wav";
    const filename = `${name}_${timestamp}${ext}`;
    this.outputPath = path.join(recordingsDir, filename);

    const platform = os.platform();
    const args = this.buildFfmpegArgs(platform, this.outputPath, source, mode);

    this.process = spawn("ffmpeg", args, { stdio: ["pipe", "pipe", "pipe"] });
    this.startTime = Date.now();

    // Handle ffmpeg errors
    this.process.stderr?.on("data", () => {
      // ffmpeg writes progress to stderr — ignore unless process exits
    });

    this.process.on("error", (err) => {
      console.error(`\nffmpeg error: ${err.message}`);
      process.exit(1);
    });

    // Save metadata
    const meta: RecordingMeta = {
      name,
      audioPath: this.outputPath,
      slidesPath: slidesPath ? path.resolve(slidesPath) : undefined,
      createdAt: new Date().toISOString(),
      type: mode,
    };
    const metaPath = this.outputPath.replace(/\.(wav|mp4)$/, ".json");
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));

    return this.outputPath;
  }

  /**
   * Stop recording gracefully. Updates metadata with duration.
   */
  stop(): Promise<number> {
    return new Promise((resolve) => {
      if (!this.process) {
        resolve(0);
        return;
      }

      const timeout = setTimeout(() => {
        // Force kill if ffmpeg doesn't respond in 5s
        this.process?.kill("SIGKILL");
      }, 5000);

      this.process.on("close", (code) => {
        clearTimeout(timeout);
        this.process = null;

        // Update metadata with duration
        const duration = this.getDuration();
        const metaPath = this.outputPath.replace(/\.(wav|mp4)$/, ".json");
        try {
          const meta = JSON.parse(fs.readFileSync(metaPath, "utf-8")) as RecordingMeta;
          meta.duration = duration;
          fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
        } catch {}

        resolve(code ?? 0);
      });

      // Send 'q' to ffmpeg stdin for graceful stop
      this.process.stdin?.write("q");
      this.process.stdin?.end();
    });
  }

  getDuration(): number {
    return Math.round((Date.now() - this.startTime) / 1000);
  }

  private buildFfmpegArgs(platform: string, outputPath: string, source?: string, mode: "audio" | "video" = "audio"): string[] {
    const audioSource = source || (platform === "linux" ? detectMonitorSource() : platform === "darwin" ? ":0" : "audio=Stereo Mix");
    
    if (mode === "audio") {
      if (platform === "linux") return ["-y", "-f", "pulse", "-i", audioSource, "-ac", "1", "-ar", "16000", "-acodec", "pcm_s16le", outputPath];
      if (platform === "darwin") return ["-y", "-f", "avfoundation", "-i", audioSource, "-ac", "1", "-ar", "16000", "-acodec", "pcm_s16le", outputPath];
      return ["-y", "-f", "dshow", "-i", audioSource, "-ac", "1", "-ar", "16000", "-acodec", "pcm_s16le", outputPath];
    } else {
      // Video mode (Screen + Audio) at 1 FPS
      if (platform === "linux") return ["-y", "-f", "x11grab", "-framerate", "1", "-video_size", "1920x1080", "-i", ":0.0", "-f", "pulse", "-i", audioSource, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "32", "-c:a", "aac", outputPath];
      if (platform === "darwin") return ["-y", "-f", "avfoundation", "-framerate", "1", "-i", `1:${audioSource}`, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "32", "-c:a", "aac", outputPath];
      return ["-y", "-f", "gdigrab", "-framerate", "1", "-i", "desktop", "-f", "dshow", "-i", audioSource, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "32", "-c:a", "aac", outputPath];
    }
  }
}

/**
 * List all recordings with metadata.
 */
export function listRecordings(): RecordingMeta[] {
  const dir = getRecordingsDir();
  if (!fs.existsSync(dir)) return [];

  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      try {
        return JSON.parse(fs.readFileSync(path.join(dir, f), "utf-8")) as RecordingMeta;
      } catch {
        return null;
      }
    })
    .filter((m): m is RecordingMeta => m !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Get the most recent recording.
 */
export function getLatestRecording(): RecordingMeta | null {
  const recordings = listRecordings();
  return recordings[0] ?? null;
}

/**
 * Delete a recording by name (removes audio + metadata).
 */
export function deleteRecording(name: string): boolean {
  const recordings = listRecordings();
  const recording = recordings.find((r) => r.name === name);
  if (!recording) return false;

  try {
    if (fs.existsSync(recording.audioPath)) fs.unlinkSync(recording.audioPath);
    const metaPath = recording.audioPath.replace(/\.(wav|mp4)$/, ".json");
    if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
    return true;
  } catch {
    return false;
  }
}
