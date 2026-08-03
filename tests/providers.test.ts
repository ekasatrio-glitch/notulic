import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { transcribeAudio } from "../src/services/stt.js";
import { generateNotulenFromTranscript } from "../src/services/ai.js";

test("xAI STT uses multipart transcription endpoint and parses timestamps", async () => {
  const requests: { url?: string; contentType?: string; body?: string }[] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", chunk => body += chunk.toString("latin1"));
    req.on("end", () => {
      requests.push({ url: req.url, contentType: req.headers["content-type"], body });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        text: "Halo dunia.",
        duration: 2,
        words: [{ text: "Halo", start: 0, end: 0.8 }, { text: "dunia.", start: 0.8, end: 2 }],
      }));
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server failed");
  const temp = path.join(os.tmpdir(), `notulic-stt-${Date.now()}.m4a`);
  fs.writeFileSync(temp, "fake audio bytes");
  const previous = { ...process.env };
  try {
    process.env.STT_PROVIDER = "xai";
    process.env.STT_API_KEY = "test-key";
    process.env.STT_BASE_URL = `http://127.0.0.1:${address.port}/v1`;
    const result = await transcribeAudio(temp);
    assert.equal(result.text, "Halo dunia.");
    assert.deepEqual(result.segments, [{ start: 0, end: 2, text: "Halo dunia.", speaker: undefined }]);
    assert.equal(requests[0].url, "/v1/stt");
    assert.match(requests[0].contentType || "", /^multipart\/form-data; boundary=/);
    assert.match(requests[0].body || "", /name="format"\r\n\r\ntrue/);
    assert.match(requests[0].body || "", /name="language"\r\n\r\nid/);
    assert.ok((requests[0].body || "").indexOf('name="file"') > (requests[0].body || "").indexOf('name="language"'));
    assert.doesNotMatch(requests[0].body || "", /name="model"/);
  } finally {
    process.env = previous;
    fs.rmSync(temp, { force: true });
    server.close();
  }
});

test("xAI quota response falls back to Deepgram Indonesian STT", async () => {
  let deepgramRequest: { url?: string; authorization?: string; contentType?: string } = {};
  const server = http.createServer((req, res) => {
    if (req.url === "/xai/v1/stt") {
      res.writeHead(429, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "quota exhausted" }));
      return;
    }
    if (req.url?.startsWith("/deepgram/v1/listen?")) {
      deepgramRequest = {
        url: req.url,
        authorization: req.headers.authorization,
        contentType: req.headers["content-type"],
      };
      req.resume();
      req.on("end", () => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ results: { channels: [{ alternatives: [{
          transcript: "Pengalaman klinis penting.",
          words: [
            { word: "pengalaman", punctuated_word: "Pengalaman", start: 0, end: 0.5 },
            { word: "klinis", punctuated_word: "klinis", start: 0.5, end: 1 },
            { word: "penting", punctuated_word: "penting.", start: 1, end: 1.5 },
          ],
        }] }] } }));
      });
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server failed");
  const temp = path.join(os.tmpdir(), `notulic-fallback-${Date.now()}.m4a`);
  fs.writeFileSync(temp, "fake audio bytes");
  const previous = { ...process.env };
  try {
    process.env.STT_PROVIDER = "xai";
    process.env.STT_API_KEY = "test-xai-key";
    process.env.STT_BASE_URL = `http://127.0.0.1:${address.port}/xai/v1`;
    process.env.DEEPGRAM_API_KEY = "test-deepgram-key";
    process.env.DEEPGRAM_BASE_URL = `http://127.0.0.1:${address.port}/deepgram/v1`;
    process.env.DEEPGRAM_MODEL = "nova-3";
    process.env.DEEPGRAM_LANGUAGE = "id";
    const result = await transcribeAudio(temp);
    assert.equal(result.provider, "deepgram");
    assert.equal(result.model, "nova-3");
    assert.equal(result.text, "Pengalaman klinis penting.");
    assert.deepEqual(result.segments, [{ start: 0, end: 1.5, text: "Pengalaman klinis penting.", speaker: undefined }]);
    assert.equal(deepgramRequest.authorization, "Token test-deepgram-key");
    assert.equal(deepgramRequest.contentType, "audio/mp4");
    assert.match(deepgramRequest.url || "", /model=nova-3/);
    assert.match(deepgramRequest.url || "", /language=id/);
    assert.match(deepgramRequest.url || "", /smart_format=true/);
  } finally {
    process.env = previous;
    fs.rmSync(temp, { force: true });
    server.close();
  }
});

test("text-only notes route transcript to OpenAI-compatible endpoint", async () => {
  let requestBody: any;
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", chunk => body += chunk.toString());
    req.on("end", () => {
      requestBody = JSON.parse(body);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        choices: [{ message: { content: "[START_NOTULEN]\nCatatan ringkas\n[END_NOTULEN]" } }],
        usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 },
      }));
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server failed");
  try {
    const result = await generateNotulenFromTranscript("test-key", "Transkrip kuliah", {
      baseUrl: `http://127.0.0.1:${address.port}/9router/v1`,
      modelName: "grok-test",
      visualContextText: "Slide menjelaskan dukungan psikososial.",
    });
    assert.equal(result.text, "Catatan ringkas");
    assert.equal(result.usage?.totalTokens, 110);
    assert.equal(requestBody.model, "grok-test");
    const serialized = JSON.stringify(requestBody);
    assert.match(serialized, /Transkrip kuliah/);
    assert.match(serialized, /SPOKEN-CONTENT COMPLETENESS/);
    assert.match(serialized, /clinical experiences, patient stories\/cases/);
    assert.match(serialized, /Slides are supplemental context only/);
    assert.match(serialized, /START_VISUAL_CONTEXT/);
    assert.match(serialized, /dukungan psikososial/);
    assert.doesNotMatch(serialized, /input_audio|base64/);
    assert.doesNotMatch(serialized, /image_url|application\/pdf/);
  } finally {
    server.close();
  }
});

test("DeepSeek notes disable thinking and prohibit invented clinical outcomes", async () => {
  let requestBody: any;
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", chunk => body += chunk.toString());
    req.on("end", () => {
      requestBody = JSON.parse(body);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({
        choices: [{ message: { content: "[START_NOTULEN]\nCatatan faktual\n[END_NOTULEN]" } }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      }));
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server failed");
  try {
    await generateNotulenFromTranscript("test-key", "Keluarga mendapat penjelasan.", {
      baseUrl: `http://127.0.0.1:${address.port}`,
      modelName: "deepseek-v4-flash",
    });
    assert.deepEqual(requestBody.thinking, { type: "disabled" });
    assert.match(JSON.stringify(requestBody), /Never infer that a patient\/family understood advice/);
    assert.match(JSON.stringify(requestBody), /Tidak disebutkan/);
  } finally {
    server.close();
  }
});
