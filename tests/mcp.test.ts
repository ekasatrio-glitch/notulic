import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

test("official MCP stdio server lists async tools and keeps secrets out of doctor", { timeout: 30_000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "notulic-mcp-test-"));
  const inputRoot = path.join(root, "inbox");
  const outputRoot = path.join(root, "output");
  fs.mkdirSync(inputRoot);
  const secret = "sk-this-secret-must-never-appear-123456";
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["dist/core/mcp.js"],
    cwd: process.cwd(),
    stderr: "pipe",
    env: {
      ...process.env as Record<string, string>,
      HOME: path.join(root, "home"),
      NOTULIC_STATE_DIR: path.join(root, "state"),
      NOTULIC_INPUT_ROOTS: inputRoot,
      NOTULIC_OUTPUT_ROOT: outputRoot,
      STT_PROVIDER: "xai",
      STT_API_KEY: secret,
      DEEPGRAM_API_KEY: secret,
      NOTES_API_KEY: secret,
      NOTES_BASE_URL: "https://api.deepseek.com",
      NOTES_MODEL: "deepseek-v4-flash",
      MIN_FREE_DISK_GB: "0",
    },
  });
  const client = new Client({ name: "notulic-test-client", version: "1.0.0" });
  try {
    await client.connect(transport);
    const names = (await client.listTools()).tools.map(tool => tool.name).sort();
    assert.deepEqual(names, [
      "notulic_cancel_job", "notulic_doctor", "notulic_get_result", "notulic_get_status", "notulic_start_job",
    ]);
    const result = await client.callTool({ name: "notulic_doctor", arguments: {} });
    const serialized = JSON.stringify(result);
    assert.doesNotMatch(serialized, new RegExp(secret));
    assert.match(serialized, /deepseek-v4-flash/);
    assert.match(serialized, /nova-3/);
    const missing = await client.callTool({ name: "notulic_get_status", arguments: { jobId: crypto.randomUUID() } });
    assert.equal(missing.isError, true);
    assert.match(JSON.stringify(missing), /JOB_NOT_FOUND/);
    const denied = await client.callTool({ name: "notulic_start_job", arguments: { input: "/etc/hosts" } });
    assert.equal(denied.isError, true);
    assert.match(JSON.stringify(denied), /INVALID_INPUT/);
  } finally {
    await client.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
