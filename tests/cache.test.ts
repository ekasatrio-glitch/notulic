import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { hashFile } from "../src/utils/cache.js";

test("hashFile distinguishes same basename with different content", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "notulic-cache-test-"));
  try {
    const firstDir = path.join(root, "a");
    const secondDir = path.join(root, "b");
    fs.mkdirSync(firstDir);
    fs.mkdirSync(secondDir);
    const first = path.join(firstDir, "meeting.mp4");
    const second = path.join(secondDir, "meeting.mp4");
    fs.writeFileSync(first, "first recording");
    fs.writeFileSync(second, "second recording");
    assert.notEqual(hashFile(first), hashFile(second));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
