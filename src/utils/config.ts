import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import type { AppConfig } from "../types.js";

const CONFIG_DIR = path.join(os.homedir(), ".notulic");
const CONFIG_FILE = path.join(CONFIG_DIR, "config.json");

export function getConfigDir(): string {
  return CONFIG_DIR;
}

export function getRecordingsDir(): string {
  const cfg = loadConfig();
  const dir = cfg.RECORDINGS_DIR || path.join(CONFIG_DIR, "recordings");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getOutputsDir(): string {
  const cfg = loadConfig();
  const dir = cfg.OUTPUTS_DIR || path.join(CONFIG_DIR, "outputs");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function loadConfig(): AppConfig {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      return JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8"));
    }
  } catch {}
  return {};
}

export function saveConfig(config: AppConfig): void {
  fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  fs.chmodSync(CONFIG_DIR, 0o700);
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), { mode: 0o600 });
  fs.chmodSync(CONFIG_FILE, 0o600);
}

function getSetting(key: keyof AppConfig): string | undefined {
  const env = process.env[key];
  if (env) return env;
  return loadConfig()[key];
}

export function getApiKey(): string | undefined {
  // env var takes priority
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  if (process.env.NINEROUTER_KEY) return process.env.NINEROUTER_KEY;

  // .env file in cwd
  try {
    const envPath = path.join(process.cwd(), ".env");
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, "utf-8");
      const match = content.match(/^\s*GEMINI_API_KEY\s*=\s*(.+)/m) || content.match(/^\s*NINEROUTER_KEY\s*=\s*(.+)/m);
      if (match) return match[1].trim();
    }
  } catch {}

  // config file
  const cfg = loadConfig();
  return cfg.GEMINI_API_KEY;
}

export function getApiBaseUrl(): string | undefined {
  if (process.env.API_BASE_URL) return process.env.API_BASE_URL;
  if (process.env.NINEROUTER_URL) return `${process.env.NINEROUTER_URL.replace(/\/$/, "")}/v1`;

  try {
    const envPath = path.join(process.cwd(), ".env");
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, "utf-8");
      const match = content.match(/^\s*API_BASE_URL\s*=\s*(.+)/m) || content.match(/^\s*NINEROUTER_URL\s*=\s*(.+)/m);
      if (match) {
        const val = match[1].trim();
        return val.includes("/v1") ? val : `${val}/v1`;
      }
    }
  } catch {}

  const cfg = loadConfig();
  return cfg.API_BASE_URL;
}

export function getModelName(): string {
  if (process.env.MODEL_NAME) return process.env.MODEL_NAME;

  try {
    const envPath = path.join(process.cwd(), ".env");
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, "utf-8");
      const match = content.match(/^\s*MODEL_NAME\s*=\s*(.+)/m);
      if (match) return match[1].trim();
    }
  } catch {}

  const cfg = loadConfig();
  return cfg.MODEL_NAME || "gemini-3.5-flash";
}

export function getSttProvider(): "xai" | "gemini" {
  return getSetting("STT_PROVIDER") === "xai" ? "xai" : "gemini";
}

export function getSttApiKey(): string | undefined {
  return getSetting("STT_API_KEY") || process.env.XAI_API_KEY || getApiKey();
}

export function getSttBaseUrl(): string {
  return (getSetting("STT_BASE_URL") || "https://api.x.ai/v1").replace(/\/$/, "");
}

export function getSttModel(): string {
  return getSttProvider() === "xai" ? "xai-stt" : getSetting("STT_MODEL") || getModelName();
}

export function getDeepgramApiKey(): string | undefined {
  return getSetting("DEEPGRAM_API_KEY");
}

export function getDeepgramBaseUrl(): string {
  return (getSetting("DEEPGRAM_BASE_URL") || "https://api.deepgram.com/v1").replace(/\/$/, "");
}

export function getDeepgramModel(): string {
  return getSetting("DEEPGRAM_MODEL") || "nova-3";
}

export function getDeepgramLanguage(): string {
  return getSetting("DEEPGRAM_LANGUAGE") || "id";
}

export function getSttCacheModel(): string {
  const primary = getSttModel();
  return getSttProvider() === "xai" && getDeepgramApiKey()
    ? `${primary}+deepgram:${getDeepgramModel()}:${getDeepgramLanguage()}`
    : primary;
}

export function getVisionApiKey(): string | undefined {
  return getSetting("VISION_API_KEY") || process.env.GEMINI_API_KEY || getApiKey();
}

export function getVisionBaseUrl(): string | undefined {
  return getSetting("VISION_BASE_URL");
}

export function getVisionModel(): string {
  return getSetting("VISION_MODEL") || getModelName();
}

export function getNotesApiKey(): string | undefined {
  return getSetting("NOTES_API_KEY") || process.env.XAI_API_KEY || getApiKey();
}

export function getNotesBaseUrl(): string | undefined {
  return getSetting("NOTES_BASE_URL") || getApiBaseUrl();
}

export function getNotesModel(): string {
  return getSetting("NOTES_MODEL") || getModelName();
}

export function getResourceLimits() {
  return {
    cacheMaxGb: Number(getSetting("CACHE_MAX_GB") || 10),
    cacheTtlDays: Number(getSetting("CACHE_TTL_DAYS") || 7),
    minFreeDiskGb: Number(getSetting("MIN_FREE_DISK_GB") || 8),
  };
}
