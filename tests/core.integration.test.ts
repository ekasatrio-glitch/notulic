import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";

function runCore(args: string[], env: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", "src/core/cli.ts", ...args], {
      cwd: process.cwd(),
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", chunk => output += chunk);
    child.stderr.on("data", chunk => output += chunk);
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve() : reject(new Error(`Core exited ${code}:\n${output}`)));
  });
}

test("Core caches STT and creates local subtitle while notes stay text-only", { timeout: 120_000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "notulic-core-test-"));
  const home = path.join(root, "home");
  const input = path.join(root, "sample.m4a");
  const output1 = path.join(root, "output-1");
  const output2 = path.join(root, "output-2");
  fs.mkdirSync(home);
  execFileSync("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=1",
    "-c:a", "aac", "-b:a", "48k", input,
  ]);

  let sttRequests = 0;
  let notesRequests = 0;
  const server = http.createServer((req, res) => {
    let body = Buffer.alloc(0);
    req.on("data", chunk => body = Buffer.concat([body, chunk]));
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      if (req.url === "/v1/stt") {
        sttRequests += 1;
        res.end(JSON.stringify({
          text: "Kuliah membahas cache.",
          duration: 1,
          words: [
            { text: "Kuliah", start: 0, end: 0.25 },
            { text: "membahas", start: 0.25, end: 0.6 },
            { text: "cache.", start: 0.6, end: 1 },
          ],
        }));
        return;
      }
      if (req.url === "/9router/v1/chat/completions") {
        notesRequests += 1;
        const request = JSON.parse(body.toString());
        assert.match(JSON.stringify(request), /Kuliah membahas cache/);
        assert.doesNotMatch(JSON.stringify(request), /input_audio|data:audio|base64/);
        res.end(JSON.stringify({
          choices: [{ message: { content: "[START_NOTULEN]\n# Notulen Cache\nRingkasan.\n[END_NOTULEN]" } }],
          usage: { prompt_tokens: 20, completion_tokens: 5, total_tokens: 25 },
        }));
        return;
      }
      res.writeHead(404).end();
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server failed");

  const env = {
    ...process.env,
    HOME: home,
    STT_PROVIDER: "xai",
    STT_API_KEY: "test-stt-key",
    STT_BASE_URL: `http://127.0.0.1:${address.port}/v1`,
    NOTES_API_KEY: "test-notes-key",
    NOTES_MODEL: "test-notes-model",
    NOTES_BASE_URL: `http://127.0.0.1:${address.port}/9router/v1`,
    MIN_FREE_DISK_GB: "0",
  };
  const commonArgs = ["--input", input, "--no-screenshots", "--no-transkrip", "--subtitle"];

  try {
    await runCore([...commonArgs, "--output", output1], env);
    await runCore([...commonArgs, "--output", output2], env);

    assert.equal(sttRequests, 1, "second run should use the transcript cache");
    assert.equal(notesRequests, 2, "notes are generated for each requested output directory");
    assert.equal(fs.existsSync(path.join(output1, "transkrip.txt")), false);
    assert.match(fs.readFileSync(path.join(output1, "subtitle.srt"), "utf8"), /00:00:00,000 --> 00:00:01,000/);
    assert.match(fs.readFileSync(path.join(output1, "notulen.md"), "utf8"), /Notulen Cache/);
    const processLog = JSON.parse(fs.readFileSync(path.join(output2, "process.json"), "utf8"));
    assert.equal(processLog.stages.stt.provider, "xai");
    assert.equal(processLog.stages.stt.model, "xai-stt");
    assert.equal(processLog.stages.stt.cacheHit, true);
    assert.equal(processLog.stages.stt.costUsd, 0);
    assert.equal(processLog.stages.notes.model, "test-notes-model");
    assert.equal(processLog.tokenUsage.totalTokens, 25);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
