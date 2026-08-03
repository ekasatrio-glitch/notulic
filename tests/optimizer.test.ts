import assert from "node:assert/strict";
import test from "node:test";
import { optimizePrompt } from "../src/services/aiOptimizer.js";

test("RTK preserves content while reducing whitespace", () => {
  const result = optimizePrompt("Title\n\n\nBody    text", { mode: "rtk" });
  assert.equal(result.prompt, "Title\n\nBody text");
  assert.ok(result.optimizedLength < result.originalLength);
});
