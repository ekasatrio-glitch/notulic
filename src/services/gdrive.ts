import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import chalk from "chalk";
import ora from "ora";
import { loadConfig } from "../utils/config.js";

export interface GDriveConfig {
  accessToken?: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
  folderId?: string;
  autoUpload?: boolean;
}

/**
 * Gets Google Drive configuration settings
 */
export function getGDriveConfig(): GDriveConfig {
  const cfg = loadConfig();
  return {
    accessToken: (cfg as any).GDRIVE_ACCESS_TOKEN || process.env.GDRIVE_ACCESS_TOKEN,
    refreshToken: (cfg as any).GDRIVE_REFRESH_TOKEN || process.env.GDRIVE_REFRESH_TOKEN,
    clientId: (cfg as any).GDRIVE_CLIENT_ID || process.env.GDRIVE_CLIENT_ID,
    clientSecret: (cfg as any).GDRIVE_CLIENT_SECRET || process.env.GDRIVE_CLIENT_SECRET,
    folderId: (cfg as any).GDRIVE_FOLDER_ID || process.env.GDRIVE_FOLDER_ID,
    autoUpload: (cfg as any).GDRIVE_AUTO_UPLOAD === "true" || process.env.GDRIVE_AUTO_UPLOAD === "true",
  };
}

/**
 * Checks if rclone command is available on system
 */
export function hasRclone(): boolean {
  try {
    const check = spawnSync("rclone", ["version"]);
    return check.status === 0;
  } catch {
    return false;
  }
}

/**
 * Obtains a fresh access token using refresh_token if available
 */
async function refreshAccessToken(config: GDriveConfig): Promise<string | null> {
  if (!config.refreshToken || !config.clientId || !config.clientSecret) {
    return config.accessToken || null;
  }

  try {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: config.refreshToken,
        grant_type: "refresh_token",
      }),
    });

    if (res.ok) {
      const data = (await res.json()) as { access_token?: string };
      return data.access_token || null;
    }
  } catch (e) {}

  return config.accessToken || null;
}

/**
 * Creates a folder on Google Drive via REST API
 */
async function createDriveFolder(
  token: string,
  folderName: string,
  parentFolderId?: string
): Promise<string> {
  const metadata: any = {
    name: folderName,
    mimeType: "application/vnd.google-apps.folder",
  };
  if (parentFolderId) {
    metadata.parents = [parentFolderId];
  }

  const res = await fetch("https://www.googleapis.com/drive/v3/files", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(metadata),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Drive API Folder Create Failed (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as { id: string };
  return data.id;
}

/**
 * Uploads a single file to Google Drive folder
 */
async function uploadFileToDrive(
  token: string,
  filePath: string,
  driveFolderId: string
): Promise<void> {
  const fileName = path.basename(filePath);
  const fileBuffer = fs.readFileSync(filePath);

  const metadata = {
    name: fileName,
    parents: [driveFolderId],
  };

  const boundary = "-------314159265358979323846";
  const delimiter = `\r\n--${boundary}\r\n`;
  const closeDelimiter = `\r\n--${boundary}--`;

  const mimeType = fileName.endsWith(".pdf")
    ? "application/pdf"
    : fileName.endsWith(".md") || fileName.endsWith(".txt")
    ? "text/plain"
    : fileName.endsWith(".srt")
    ? "text/plain"
    : fileName.endsWith(".jpg") || fileName.endsWith(".jpeg")
    ? "image/jpeg"
    : "application/octet-stream";

  const multipartBody = Buffer.concat([
    Buffer.from(
      delimiter +
        "Content-Type: application/json\r\n\r\n" +
        JSON.stringify(metadata) +
        delimiter +
        `Content-Type: ${mimeType}\r\n\r\n`
    ),
    fileBuffer,
    Buffer.from(closeDelimiter),
  ]);

  const res = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Failed to upload ${fileName} (${res.status}): ${err}`);
  }
}

export interface GDriveUploadResult {
  success: boolean;
  folderUrl?: string;
  message: string;
}

/**
 * Uploads an entire output directory to Google Drive
 */
export async function uploadFolderToDrive(
  localFolderPath: string,
  customFolderName?: string
): Promise<GDriveUploadResult> {
  const config = getGDriveConfig();
  const folderName = customFolderName || path.basename(localFolderPath);

  // 1. Try rclone first if configured & available
  if (hasRclone()) {
    const spinner = ora(`Uploading folder to Google Drive via rclone...`).start();
    try {
      execFileSync("rclone", ["copy", localFolderPath, `gdrive:${folderName}`], {
        stdio: "ignore",
      });
      spinner.succeed(`Uploaded to Google Drive (rclone): gdrive:${folderName}`);
      return {
        success: true,
        message: `Uploaded to Google Drive (rclone): gdrive:${folderName}`,
      };
    } catch (err: any) {
      spinner.fail("rclone upload failed, trying REST API...");
    }
  }

  // 2. Try REST API with OAuth Access/Refresh Token
  const token = await refreshAccessToken(config);
  if (!token) {
    return {
      success: false,
      message:
        "Google Drive API Token is not configured. Set GDRIVE_ACCESS_TOKEN or GDRIVE_REFRESH_TOKEN using 'notulic config set GDRIVE_ACCESS_TOKEN=xxx'.",
    };
  }

  const spinner = ora(`Uploading ${folderName} to Google Drive...`).start();

  try {
    const driveFolderId = await createDriveFolder(token, folderName, config.folderId);

    const entries = fs.readdirSync(localFolderPath);
    for (const entry of entries) {
      const fullPath = path.join(localFolderPath, entry);
      const stat = fs.statSync(fullPath);
      if (stat.isFile()) {
        spinner.text = `Uploading file: ${entry}...`;
        await uploadFileToDrive(token, fullPath, driveFolderId);
      } else if (stat.isDirectory()) {
        const subFolderId = await createDriveFolder(token, entry, driveFolderId);
        const subEntries = fs.readdirSync(fullPath);
        for (const subEntry of subEntries) {
          const subPath = path.join(fullPath, subEntry);
          if (fs.statSync(subPath).isFile()) {
            await uploadFileToDrive(token, subPath, subFolderId);
          }
        }
      }
    }

    const folderUrl = `https://drive.google.com/drive/folders/${driveFolderId}`;
    spinner.succeed(`Google Drive Upload Complete!`);
    return {
      success: true,
      folderUrl,
      message: `Folder uploaded successfully: ${folderUrl}`,
    };
  } catch (err: any) {
    spinner.fail("Google Drive Upload Failed");
    return {
      success: false,
      message: `Google Drive upload error: ${err.message || err}`,
    };
  }
}
