import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import ora from "ora";

/** Extracts a Google Drive file ID from a share URL. Folder URLs are rejected. */
export function getGoogleDriveFileId(url: string): string | null {
  try {
    const parsed = new URL(normalizeUrl(url));
    if (!/(^|\.)drive\.google\.com$/i.test(parsed.hostname)) return null;
    const match = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    return match?.[1] || parsed.searchParams.get("id");
  } catch {
    return null;
  }
}

/** True only for a Google Drive *file* share URL, never a folder URL. */
export function isGoogleDriveFileUrl(url: string): boolean {
  return getGoogleDriveFileId(url) !== null;
}

/**
 * Checks if a string is a web URL (HTTP/HTTPS or YouTube link format)
 */
export function isUrl(str: string): boolean {
  if (!str) return false;
  const trimmed = str.trim();
  return (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("www.") ||
    /^(youtube\.com|youtu\.be)\//i.test(trimmed)
  );
}

function filenameFromDisposition(value: string | null): string | null {
  if (!value) return null;
  const utf8 = value.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8) return decodeURIComponent(utf8[1]);
  const plain = value.match(/filename="?([^";]+)"?/i);
  return plain?.[1] || null;
}

/** Downloads a publicly shared Google Drive file without using user login/cookies. */
async function downloadGoogleDriveFile(fileId: string, outputDir: string): Promise<DownloadMediaResult> {
  const url = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`;
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) throw new Error(`Google Drive download failed (${response.status}). Ensure the file is shared as Anyone with the link → Viewer.`);
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("text/html")) {
    throw new Error("Google Drive returned a login/access page. Ensure the video is shared as Anyone with the link → Viewer.");
  }
  const suggested = filenameFromDisposition(response.headers.get("content-disposition")) || `google_drive_${fileId}.mp4`;
  const filename = path.basename(suggested).replace(/[^a-zA-Z0-9._-]/g, "_") || `google_drive_${fileId}.mp4`;
  const destination = path.join(outputDir, filename);
  const expectedBytes = Number(response.headers.get("content-length") || 0);
  const maxBytes = 10 * 1024 ** 3;
  if (expectedBytes > maxBytes) throw new Error("Google Drive file exceeds Notulic's supported 10 GB maximum.");
  const availableBytes = Number(execFileSync("df", ["-Pk", outputDir], { encoding: "utf8" }).trim().split("\n").at(-1)?.trim().split(/\s+/)[3] || 0) * 1024;
  if (expectedBytes && availableBytes < expectedBytes + 2 * 1024 ** 3) throw new Error("Insufficient disk: download requires its size plus 2 GB temporary workspace.");
  if (!response.body) throw new Error("Google Drive response has no download stream.");
  const tempPath = `${destination}.part`;
  const handle = fs.openSync(tempPath, "w");
  let downloaded = 0;
  try {
    const reader = response.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      downloaded += value.byteLength;
      if (downloaded > maxBytes) throw new Error("Google Drive file exceeds Notulic's supported 10 GB maximum.");
      fs.writeSync(handle, value);
    }
  } catch (error) {
    fs.rmSync(tempPath, { force: true });
    throw error;
  } finally {
    fs.closeSync(handle);
  }
  if (downloaded === 0) { fs.rmSync(tempPath, { force: true }); throw new Error("Google Drive download returned an empty file."); }
  fs.renameSync(tempPath, destination);
  const isVideo = /\.(mp4|mkv|mov|webm|avi|m4v|wmv|flv|3gp|3g2)$/i.test(filename) || contentType.startsWith("video/");
  return { filePath: destination, title: path.basename(filename, path.extname(filename)), isVideo };
}

/**
 * Normalizes input URL string
 */
export function normalizeUrl(url: string): string {
  let trimmed = url.trim();
  if (trimmed.startsWith("www.")) {
    trimmed = `https://${trimmed}`;
  }
  return trimmed;
}

/**
 * Finds available yt-dlp executable or command
 */
export function getYtDlpCommand(): { cmd: string; argsPrefix: string[] } | null {
  // Try direct yt-dlp
  const checkDirect = spawnSync("yt-dlp", ["--version"]);
  if (checkDirect.status === 0) {
    return { cmd: "yt-dlp", argsPrefix: [] };
  }

  // Try python3 -m yt_dlp
  const checkPython = spawnSync("python3", ["-m", "yt_dlp", "--version"]);
  if (checkPython.status === 0) {
    return { cmd: "python3", argsPrefix: ["-m", "yt_dlp"] };
  }

  return null;
}

export interface DownloadMediaOptions {
  downloadVideo?: boolean;
  outputDir?: string;
}

export interface DownloadMediaResult {
  filePath: string;
  title: string;
  isVideo: boolean;
}

/**
 * Downloads audio or video from YouTube / web URL using yt-dlp
 */
export async function downloadMediaFromUrl(
  inputUrl: string,
  options: DownloadMediaOptions = {}
): Promise<DownloadMediaResult> {
  const url = normalizeUrl(inputUrl);
  const downloadsDir = options.outputDir || path.join(process.cwd(), "data", "downloads");
  fs.mkdirSync(downloadsDir, { recursive: true });

  const driveFileId = getGoogleDriveFileId(url);
  if (driveFileId) {
    const spinner = ora("Downloading publicly shared video from Google Drive...").start();
    try {
      const result = await downloadGoogleDriveFile(driveFileId, downloadsDir);
      spinner.succeed(`Downloaded Google Drive file: ${result.title}`);
      return result;
    } catch (err: any) {
      spinner.fail("Google Drive download failed");
      throw err;
    }
  }

  const ytDlp = getYtDlpCommand();
  if (!ytDlp) {
    throw new Error(
      "yt-dlp executable not found. Google Drive file links are supported directly; for YouTube/web URLs, install yt-dlp."
    );
  }

  const spinner = ora("Fetching media details from link...").start();

  let title = "youtube_media";
  try {
    const titleArgs = [...ytDlp.argsPrefix, "--js-runtimes", "node", "--get-title", "--no-playlist", url];
    const rawTitle = execFileSync(ytDlp.cmd, titleArgs, { encoding: "utf-8" }).trim();
    if (rawTitle) {
      // Remove newline warnings if any
      const lines = rawTitle.split("\n").filter((l) => !l.startsWith("WARNING:"));
      if (lines.length > 0 && lines[lines.length - 1].trim()) {
        title = lines[lines.length - 1].trim();
      }
    }
  } catch (err) {
    // Fallback: sanitized URL
    title = url.replace(/https?:\/\//, "").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 30);
  }

  const sanitizedTitle = title.replace(/[/\\?%*:|"<>]/g, "_").trim() || "downloaded_media";
  const downloadVideo = options.downloadVideo !== false;

  // Check if already downloaded
  try {
    const files = fs.readdirSync(downloadsDir);
    const existing = files.find((f) => {
      const base = path.basename(f, path.extname(f));
      return base === sanitizedTitle;
    });
    if (existing) {
      const existingPath = path.join(downloadsDir, existing);
      const isVid = /\.(mp4|mkv|mov|webm|avi)$/i.test(existingPath);
      if ((downloadVideo && isVid) || (!downloadVideo && !isVid)) {
        spinner.succeed(`Already downloaded (cached): ${title}`);
        return { filePath: existingPath, title, isVideo: isVid };
      }
    }
  } catch {}

  spinner.text = `Downloading ${downloadVideo ? "video (MP4)" : "audio (MP3)"} from YouTube/Web link...`;

  const outputPattern = path.join(downloadsDir, `${sanitizedTitle}.%(ext)s`);

  let downloadArgs: string[];
  if (downloadVideo) {
    downloadArgs = [
      ...ytDlp.argsPrefix,
      "--js-runtimes",
      "node",
      "-f",
      "bv*[ext=mp4]+ba[ext=m4a]/bestvideo+bestaudio/best",
      "--merge-output-format",
      "mp4",
      "--no-playlist",
      "-o",
      outputPattern,
      url,
    ];
  } else {
    downloadArgs = [
      ...ytDlp.argsPrefix,
      "--js-runtimes",
      "node",
      "-x",
      "--audio-format",
      "mp3",
      "--no-playlist",
      "-o",
      outputPattern,
      url,
    ];
  }

  try {
    execFileSync(ytDlp.cmd, downloadArgs, { stdio: "ignore" });
  } catch (err: any) {
    spinner.fail("Download failed");
    throw new Error(`Failed to download media from link: ${err.message || err}`);
  }

  // Find the downloaded file
  const files = fs.readdirSync(downloadsDir);
  let downloadedFile = files.find((f) => path.basename(f, path.extname(f)) === sanitizedTitle);

  if (!downloadedFile) {
    // Fallback: pick the latest modified file in downloadsDir
    const sorted = files
      .map((f) => ({
        name: f,
        mtime: fs.statSync(path.join(downloadsDir, f)).mtimeMs,
      }))
      .sort((a, b) => b.mtime - a.mtime);

    if (sorted.length === 0) {
      spinner.fail("Download directory empty");
      throw new Error("Downloaded file could not be located.");
    }
    downloadedFile = sorted[0].name;
  }

  const finalPath = path.join(downloadsDir, downloadedFile);
  const isVid = /\.(mp4|mkv|mov|webm|avi)$/i.test(finalPath);
  spinner.succeed(`Downloaded: ${title}`);
  return { filePath: finalPath, title, isVideo: isVid };
}
