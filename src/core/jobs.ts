import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { getConfigDir } from "../utils/config.js";
import type { NotulicCoreOptions, NotulicCoreResult, NotulicProgressEvent } from "./index.js";

export type JobStatus = "queued" | "preparing" | "transcribing" | "analyzing_visuals" | "generating_notes" | "generating_pdf" | "completed" | "failed" | "cancelled";

export interface NotulicJob {
  id: string;
  status: JobStatus;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
  pid?: number;
  idempotencyKey?: string;
  options: NotulicCoreOptions;
  progress?: NotulicProgressEvent;
  result?: NotulicCoreResult;
  error?: { code: string; message: string };
}

export interface StartJobInput {
  input: string;
  slides?: string;
  outputName?: string;
  generateNotulen?: boolean;
  generateTranscript?: boolean;
  generateSubtitle?: boolean;
  extractScreenshots?: boolean;
  notesFromTranscript?: boolean;
  visualContext?: "video_frames" | "slides_only" | "both";
  chunkMinutes?: number;
  aiMode?: "standard" | "caveman" | "rtk";
  idempotencyKey?: string;
}

function jobsDir(): string {
  return path.join(process.env.NOTULIC_STATE_DIR || getConfigDir(), "jobs");
}
const ACTIVE_STATUSES = new Set<JobStatus>(["queued", "preparing", "transcribing", "analyzing_visuals", "generating_notes", "generating_pdf"]);

function ensureJobsDir(): void {
  fs.mkdirSync(jobsDir(), { recursive: true, mode: 0o700 });
  fs.chmodSync(jobsDir(), 0o700);
}

function jobPath(id: string): string {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error("Invalid job ID.");
  return path.join(jobsDir(), `${id}.json`);
}

export function sanitizeError(value: unknown): string {
  return String(value instanceof Error ? value.message : value)
    .replace(/\b(?:xai-|sk-)[A-Za-z0-9_-]{12,}\b/g, "[REDACTED]")
    .replace(/\b[0-9a-f]{32,}\b/gi, "[REDACTED]")
    .slice(0, 2000);
}

export function writeJob(job: NotulicJob): void {
  ensureJobsDir();
  job.updatedAt = new Date().toISOString();
  const target = jobPath(job.id);
  const temp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(job, null, 2), { mode: 0o600 });
  fs.renameSync(temp, target);
}

export function readJob(id: string): NotulicJob {
  const target = jobPath(id);
  if (!fs.existsSync(target)) throw new Error(`Job not found: ${id}`);
  return JSON.parse(fs.readFileSync(target, "utf8"));
}

function processExists(pid: number | undefined): boolean {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

export function listJobs(): NotulicJob[] {
  ensureJobsDir();
  return fs.readdirSync(jobsDir()).filter(name => /^[a-f0-9-]{36}\.json$/.test(name)).flatMap(name => {
    try { return [JSON.parse(fs.readFileSync(path.join(jobsDir(), name), "utf8")) as NotulicJob]; } catch { return []; }
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function recoverJobs(): void {
  for (const job of listJobs()) {
    const startupExpired = job.status === "queued" && Date.now() - Date.parse(job.updatedAt) > 30_000;
    if (ACTIVE_STATUSES.has(job.status) && ((job.pid && !processExists(job.pid)) || (!job.pid && startupExpired))) {
      job.status = "failed";
      job.completedAt = new Date().toISOString();
      job.error = { code: "WORKER_CRASHED", message: "Notulic worker stopped before producing a result." };
      writeJob(job);
    }
  }
}

export function getActiveJob(): NotulicJob | undefined {
  recoverJobs();
  return listJobs().find(job => ACTIVE_STATUSES.has(job.status));
}

function rootsFromEnv(): string[] {
  return (process.env.NOTULIC_INPUT_ROOTS || path.join(process.cwd(), "data"))
    .split(",").map(value => value.trim()).filter(Boolean)
    .map(value => fs.realpathSync(path.resolve(value)));
}

function assertInsideRoot(target: string, roots: string[]): string {
  const resolved = fs.realpathSync(path.resolve(target));
  if (!roots.some(root => resolved === root || resolved.startsWith(`${root}${path.sep}`))) {
    throw new Error(`Path is outside NOTULIC_INPUT_ROOTS: ${target}`);
  }
  return resolved;
}

function validateUrl(input: string): string {
  const url = new URL(input);
  if (url.protocol !== "https:") throw new Error("Only HTTPS media URLs are allowed.");
  const allowed = (process.env.NOTULIC_ALLOWED_URL_HOSTS || "youtube.com,www.youtube.com,youtu.be")
    .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  if (!allowed.includes(url.hostname.toLowerCase())) throw new Error(`URL host is not allowed: ${url.hostname}`);
  return url.toString();
}

export function buildJobOptions(input: StartJobInput): NotulicCoreOptions {
  if (input.generateNotulen === false && input.generateTranscript === false && input.generateSubtitle === false) {
    throw new Error("At least one output must be enabled.");
  }
  const media = /^https?:\/\//i.test(input.input) ? validateUrl(input.input) : assertInsideRoot(input.input, rootsFromEnv());
  const slides = input.slides ? assertInsideRoot(input.slides, rootsFromEnv()) : undefined;
  const outputRoot = path.resolve(process.env.NOTULIC_OUTPUT_ROOT || path.join(process.cwd(), "data", "output"));
  fs.mkdirSync(outputRoot, { recursive: true, mode: 0o700 });
  const outputName = input.outputName || `${path.basename(media, path.extname(media)).replace(/[^A-Za-z0-9._-]+/g, "-")}-${Date.now()}`;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(outputName)) throw new Error("outputName contains unsupported characters.");
  if (fs.existsSync(path.join(outputRoot, outputName)) && fs.readdirSync(path.join(outputRoot, outputName)).length > 0) {
    throw new Error(`Output directory is not empty: ${outputName}`);
  }
  const chunkMinutes = input.chunkMinutes ?? 15;
  if (!Number.isInteger(chunkMinutes) || chunkMinutes < 1 || chunkMinutes > 30) throw new Error("chunkMinutes must be an integer from 1 to 30.");
  return {
    input: media,
    slides,
    outputDir: path.join(outputRoot, outputName),
    aiMode: input.aiMode || "standard",
    notesFromTranscript: input.notesFromTranscript !== false,
    visualContext: input.visualContext || "video_frames",
    extractScreenshots: input.extractScreenshots === true,
    includeSubtitle: input.generateSubtitle !== false,
    transcriptChunkMinutes: chunkMinutes,
    outputs: {
      notulen: input.generateNotulen !== false,
      transkrip: input.generateTranscript !== false,
      subtitle: input.generateSubtitle !== false,
    },
  };
}

export function startJob(input: StartJobInput): NotulicJob {
  ensureJobsDir();
  if (input.idempotencyKey) {
    const existing = listJobs().find(job => job.idempotencyKey === input.idempotencyKey);
    if (existing) return existing;
  }
  const active = getActiveJob();
  if (active) throw new Error(`JOB_ALREADY_ACTIVE:${active.id}`);
  const now = new Date().toISOString();
  const job: NotulicJob = {
    id: crypto.randomUUID(), status: "queued", createdAt: now, updatedAt: now,
    idempotencyKey: input.idempotencyKey, options: buildJobOptions(input),
  };
  writeJob(job);
  const workerPath = process.env.NOTULIC_WORKER_PATH || fileURLToPath(new URL("./worker.js", import.meta.url));
  const logFd = fs.openSync(path.join(jobsDir(), `${job.id}.log`), "a", 0o600);
  const child = spawn(process.execPath, ["--max-old-space-size=768", workerPath, "--job", job.id], {
    detached: true, stdio: ["ignore", logFd, logFd], env: process.env,
  });
  child.once("error", error => {
    try {
      const failed = readJob(job.id);
      if (ACTIVE_STATUSES.has(failed.status)) {
        failed.status = "failed";
        failed.completedAt = new Date().toISOString();
        failed.error = { code: "WORKER_CRASHED", message: sanitizeError(error) };
        writeJob(failed);
      }
    } catch {}
  });
  child.unref();
  fs.closeSync(logFd);
  job.pid = child.pid;
  writeJob(job);
  return job;
}

export function cancelJob(id: string): NotulicJob {
  const job = readJob(id);
  if (!ACTIVE_STATUSES.has(job.status)) return job;
  if (job.pid && processExists(job.pid)) {
    try { process.kill(-job.pid, "SIGTERM"); } catch { try { process.kill(job.pid, "SIGTERM"); } catch {} }
  }
  job.status = "cancelled";
  job.completedAt = new Date().toISOString();
  writeJob(job);
  return job;
}

export function jobSummary(job: NotulicJob): Record<string, unknown> {
  return {
    jobId: job.id, status: job.status, createdAt: job.createdAt, updatedAt: job.updatedAt,
    startedAt: job.startedAt, completedAt: job.completedAt, progress: job.progress,
    outputDir: job.options.outputDir, error: job.error,
  };
}
