#!/usr/bin/env node

import { processNotulicMedia, type NotulicProgressEvent } from "./index.js";
import { readJob, sanitizeError, writeJob, type JobStatus } from "./jobs.js";

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main(): Promise<void> {
  const id = argument("--job");
  if (!id) throw new Error("--job is required");
  const job = readJob(id);
  if (job.status === "cancelled") return;
  job.pid = process.pid;
  job.status = "preparing";
  job.startedAt = new Date().toISOString();
  writeJob(job);

  const result = await processNotulicMedia({
    ...job.options,
    onProgress: event => {
      const latest = readJob(id);
      if (latest.status === "cancelled") throw new Error("Job cancelled.");
      if (event.stage !== "completed") latest.status = event.stage;
      latest.progress = event;
      writeJob(latest);
    },
  });
  const latest = readJob(id);
  if (latest.status === "cancelled") return;
  latest.result = result;
  latest.completedAt = new Date().toISOString();
  if (result.success) {
    latest.status = "completed";
  } else {
    latest.status = "failed";
    latest.error = { code: "PROCESSING_FAILED", message: sanitizeError(result.error || "Notulic processing failed.") };
  }
  writeJob(latest);
}

main().catch(error => {
  const id = argument("--job");
  if (id) {
    try {
      const job = readJob(id);
      if (job.status !== "cancelled") {
        job.status = "failed";
        job.completedAt = new Date().toISOString();
        job.error = { code: "WORKER_CRASHED", message: sanitizeError(error) };
        writeJob(job);
      }
    } catch {}
  }
  console.error(`[Notulic Worker] ${sanitizeError(error)}`);
  process.exitCode = 1;
});
