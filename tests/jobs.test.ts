import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("job options enforce input roots, output names, and URL allowlist", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "notulic-jobs-policy-"));
  const inputRoot = path.join(root, "inbox");
  const outputRoot = path.join(root, "output");
  const media = path.join(inputRoot, "lecture.m4a");
  fs.mkdirSync(inputRoot);
  fs.writeFileSync(media, "audio");
  const previous = { ...process.env };
  try {
    process.env.NOTULIC_STATE_DIR = path.join(root, "state");
    process.env.NOTULIC_INPUT_ROOTS = inputRoot;
    process.env.NOTULIC_OUTPUT_ROOT = outputRoot;
    process.env.NOTULIC_ALLOWED_URL_HOSTS = "youtube.com,youtu.be";
    const { buildJobOptions } = await import(`../src/core/jobs.js?policy=${Date.now()}`);
    const options = buildJobOptions({ input: media, outputName: "lecture-1" });
    assert.equal(options.input, fs.realpathSync(media));
    assert.equal(options.outputDir, path.join(outputRoot, "lecture-1"));
    assert.throws(() => buildJobOptions({ input: "/etc/hosts" }), /outside NOTULIC_INPUT_ROOTS/);
    assert.throws(() => buildJobOptions({ input: media, outputName: "../escape" }), /unsupported characters/);
    assert.throws(() => buildJobOptions({ input: media, generateNotulen: false, generateTranscript: false, generateSubtitle: false }), /At least one output/);
    assert.throws(() => buildJobOptions({ input: "http://youtube.com/watch?v=x" }), /Only HTTPS/);
    assert.throws(() => buildJobOptions({ input: "https://example.com/video" }), /not allowed/);
  } finally {
    process.env = previous;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("job options reject symlinks escaping the input root", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "notulic-jobs-link-"));
  const inputRoot = path.join(root, "inbox");
  fs.mkdirSync(inputRoot);
  fs.symlinkSync("/etc/hosts", path.join(inputRoot, "lecture.m4a"));
  const previous = { ...process.env };
  try {
    process.env.NOTULIC_STATE_DIR = path.join(root, "state");
    process.env.NOTULIC_INPUT_ROOTS = inputRoot;
    const { buildJobOptions } = await import(`../src/core/jobs.js?link=${Date.now()}`);
    assert.throws(() => buildJobOptions({ input: path.join(inputRoot, "lecture.m4a") }), /outside NOTULIC_INPUT_ROOTS/);
  } finally {
    process.env = previous;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("job state is atomic and sanitizes exposed API keys", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "notulic-jobs-state-"));
  const previous = { ...process.env };
  try {
    process.env.NOTULIC_STATE_DIR = path.join(root, "state");
    const jobs = await import(`../src/core/jobs.js?state=${Date.now()}`);
    const now = new Date().toISOString();
    const job = { id: crypto.randomUUID(), status: "queued", createdAt: now, updatedAt: now, options: { input: "https://youtube.com/test" } } as any;
    jobs.writeJob(job);
    assert.equal(jobs.readJob(job.id).status, "queued");
    assert.equal(jobs.sanitizeError("failed sk-abcdefghijklmnopqrstuvwxyz123456"), "failed [REDACTED]");
    assert.equal(fs.readdirSync(path.join(root, "state", "jobs")).some((name: string) => name.endsWith(".tmp")), false);
  } finally {
    process.env = previous;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("detached worker persists a terminal result that can be polled", { timeout: 15_000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "notulic-jobs-worker-"));
  const inputRoot = path.join(root, "inbox");
  const outputRoot = path.join(root, "output");
  const media = path.join(inputRoot, "lecture.m4a");
  fs.mkdirSync(inputRoot);
  fs.writeFileSync(media, "not real audio");
  const previous = { ...process.env };
  try {
    process.env.NOTULIC_STATE_DIR = path.join(root, "state");
    process.env.NOTULIC_INPUT_ROOTS = inputRoot;
    process.env.NOTULIC_OUTPUT_ROOT = outputRoot;
    process.env.NOTULIC_WORKER_PATH = path.join(process.cwd(), "dist", "core", "worker.js");
    process.env.MIN_FREE_DISK_GB = "0";
    const jobs = await import(`../src/core/jobs.js?worker=${Date.now()}`);
    const job = jobs.startJob({
      input: media,
      outputName: "worker-test",
      generateNotulen: false,
      generateTranscript: true,
      generateSubtitle: false,
      idempotencyKey: "worker-test-once",
    });
    assert.equal(jobs.startJob({ input: media, idempotencyKey: "worker-test-once" }).id, job.id);
    let current = jobs.readJob(job.id);
    for (let attempt = 0; attempt < 100 && !["completed", "failed", "cancelled"].includes(current.status); attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 100));
      current = jobs.readJob(job.id);
    }
    assert.equal(current.status, "failed");
    assert.ok(current.error?.message);
    assert.doesNotMatch(JSON.stringify(current), /API_KEY|Authorization/);
  } finally {
    process.env = previous;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
