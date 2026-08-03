import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { analyzeVisualContext } from "../src/services/vision.js";

test("Gemini visual context is cached by content and only returns text", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "notulic-vision-"));
  const visual = path.join(root, "slide.png");
  fs.writeFileSync(visual, "fake image content");
  const previous = { ...process.env };
  let calls = 0;
  try {
    process.env.NOTULIC_CACHE_DIR = path.join(root, "cache");
    process.env.VISION_MODEL = "gemini-vision-test";
    const generator = async (paths: string[], model: string) => {
      calls += 1;
      assert.deepEqual(paths, [visual]);
      assert.equal(model, "gemini-vision-test");
      return {
        text: "### Slide 1\n- Prinsip konseling genetik",
        usage: { promptTokens: 8, completionTokens: 4, totalTokens: 12 },
      };
    };
    const first = await analyzeVisualContext([visual], generator);
    const second = await analyzeVisualContext([visual], generator);
    assert.equal(calls, 1);
    assert.equal(first.cacheHit, false);
    assert.equal(second.cacheHit, true);
    assert.equal(second.text, first.text);
    assert.equal(second.usage?.totalTokens, 12);
  } finally {
    process.env = previous;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
