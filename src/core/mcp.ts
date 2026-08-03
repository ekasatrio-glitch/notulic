#!/usr/bin/env node

import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import * as z from "zod/v4";
import {
  getDeepgramApiKey, getDeepgramLanguage, getDeepgramModel, getNotesApiKey,
  getNotesBaseUrl, getNotesModel, getResourceLimits, getSttApiKey, getSttBaseUrl,
  getSttModel, getSttProvider,
  getVisionApiKey, getVisionBaseUrl, getVisionModel,
} from "../utils/config.js";
import { cancelJob, getActiveJob, jobSummary, readJob, sanitizeError, startJob } from "./jobs.js";

// MCP reserves stdout for protocol frames. All application logs go to stderr.
console.log = (...args: unknown[]) => console.error(...args);
console.warn = (...args: unknown[]) => console.error(...args);

function toolResult(value: Record<string, unknown>, isError = false) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
    structuredContent: value,
    ...(isError ? { isError: true } : {}),
  };
}

function toolError(code: string, error: unknown, extra: Record<string, unknown> = {}) {
  return toolResult({ code, message: sanitizeError(error), ...extra }, true);
}

function createServer(): McpServer {
  const server = new McpServer({ name: "notulic", version: "0.2.0" }, { capabilities: { tools: {} } });

  server.registerTool("notulic_start_job", {
    title: "Start Notulic Job",
    description: "Start one persistent asynchronous lecture transcription job. Returns immediately with a jobId for status polling.",
    inputSchema: z.object({
      input: z.string().min(1).describe("HTTPS media URL or local file under NOTULIC_INPUT_ROOTS"),
      slides: z.string().min(1).optional(),
      outputName: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/).optional(),
      generateNotulen: z.boolean().default(true),
      generateTranscript: z.boolean().default(true),
      generateSubtitle: z.boolean().default(true),
      extractScreenshots: z.boolean().default(false),
      notesFromTranscript: z.boolean().default(true),
      visualContext: z.enum(["video_frames", "slides_only", "both"]).default("video_frames"),
      chunkMinutes: z.number().int().min(1).max(30).default(15),
      aiMode: z.enum(["standard", "caveman", "rtk"]).default("standard"),
      idempotencyKey: z.string().min(1).max(200).optional(),
    }),
    annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, async input => {
    try {
      const job = startJob(input);
      return toolResult({ ...jobSummary(job), message: "Job accepted. Poll notulic_get_status with this jobId." });
    } catch (error) {
      const match = sanitizeError(error).match(/^JOB_ALREADY_ACTIVE:([a-f0-9-]{36})$/);
      return match
        ? toolError("JOB_ALREADY_ACTIVE", "One Notulic job is already active.", { activeJobId: match[1] })
        : toolError("INVALID_INPUT", error);
    }
  });

  server.registerTool("notulic_get_status", {
    title: "Get Notulic Job Status",
    description: "Read bounded progress for an asynchronous Notulic job without returning transcript content.",
    inputSchema: z.object({ jobId: z.string().uuid() }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  }, async ({ jobId }) => {
    try { return toolResult(jobSummary(readJob(jobId))); }
    catch (error) { return toolError("JOB_NOT_FOUND", error); }
  });

  server.registerTool("notulic_get_result", {
    title: "Get Notulic Job Result",
    description: "Return output paths, usage, costs, and warnings for a completed job. Long transcript content is never embedded.",
    inputSchema: z.object({ jobId: z.string().uuid() }),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  }, async ({ jobId }) => {
    try {
      const job = readJob(jobId);
      if (job.status !== "completed" || !job.result) return toolError("JOB_NOT_COMPLETE", `Job status is ${job.status}.`, jobSummary(job));
      return toolResult({ ...jobSummary(job), result: job.result });
    } catch (error) { return toolError("JOB_NOT_FOUND", error); }
  });

  server.registerTool("notulic_cancel_job", {
    title: "Cancel Notulic Job",
    description: "Stop the active Notulic worker and mark its persistent job as cancelled.",
    inputSchema: z.object({ jobId: z.string().uuid() }),
    annotations: { destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, async ({ jobId }) => {
    try { return toolResult(jobSummary(cancelJob(jobId))); }
    catch (error) { return toolError("JOB_NOT_FOUND", error); }
  });

  server.registerTool("notulic_doctor", {
    title: "Check Notulic Runtime",
    description: "Check dependencies, disk, providers, and active job without making API requests or exposing secrets.",
    inputSchema: z.object({}),
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  }, async () => {
    try {
      const limits = getResourceLimits();
      const outputRoot = process.env.NOTULIC_OUTPUT_ROOT || process.cwd();
      fs.mkdirSync(outputRoot, { recursive: true, mode: 0o700 });
      const freeKb = Number(spawnSync("df", ["-Pk", outputRoot], { encoding: "utf8" }).stdout.trim().split("\n").at(-1)?.trim().split(/\s+/)[3] || 0);
      const active = getActiveJob();
      return toolResult({
        dependencies: {
          ffmpeg: spawnSync("ffmpeg", ["-version"]).status === 0,
          ffprobe: spawnSync("ffprobe", ["-version"]).status === 0,
          ytDlp: spawnSync("yt-dlp", ["--version"]).status === 0,
        },
        freeDiskGb: Number((freeKb / 1024 ** 2).toFixed(2)),
        minimumFreeDiskGb: limits.minFreeDiskGb,
        stt: { provider: getSttProvider(), endpoint: getSttBaseUrl(), model: getSttModel(), keyConfigured: !!getSttApiKey() },
        fallback: { provider: "deepgram", model: getDeepgramModel(), language: getDeepgramLanguage(), keyConfigured: !!getDeepgramApiKey() },
        vision: { provider: "gemini", endpoint: getVisionBaseUrl() || "Gemini direct", model: getVisionModel(), keyConfigured: !!getVisionApiKey() },
        notes: { endpoint: getNotesBaseUrl() || "Gemini direct", model: getNotesModel(), keyConfigured: !!getNotesApiKey() },
        activeJob: active ? jobSummary(active) : null,
      });
    } catch (error) { return toolError("DOCTOR_FAILED", error); }
  });

  return server;
}

serveStdio(createServer, { onerror: error => console.error(`[Notulic MCP] ${sanitizeError(error)}`) });
