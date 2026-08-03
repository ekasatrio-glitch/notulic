import assert from "node:assert/strict";
import test from "node:test";
import { offsetSegments, segmentsToSrt } from "../src/services/stt.js";

test("offsetSegments applies chunk offset", () => {
  const result = offsetSegments([{ start: 1, end: 2.5, text: "Halo" }], 900);
  assert.deepEqual(result, [{ start: 901, end: 902.5, text: "Halo" }]);
});

test("segmentsToSrt formats timestamps locally", () => {
  assert.equal(segmentsToSrt([{ start: 1.25, end: 3.5, text: "Halo", speaker: "Dosen" }]),
    "1\n00:00:01,250 --> 00:00:03,500\nDosen: Halo\n");
});
