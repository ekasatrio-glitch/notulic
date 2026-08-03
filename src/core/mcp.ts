#!/usr/bin/env node

import { processNotulicMedia } from "./index.js";
import readline from "node:readline";

/**
 * Model Context Protocol (MCP) Server for Notulic Core.
 * Allows Hermes Agent to call Notulic tools directly via JSON-RPC over stdio.
 */

interface JSONRPCRequest {
  jsonrpc: string;
  id: number | string;
  method: string;
  params?: any;
}

// MCP reserves stdout exclusively for JSON-RPC messages. Notulic's processing
// status logs must use stderr; otherwise they corrupt the protocol stream.
console.log = (...args: unknown[]) => console.error(...args);
console.warn = (...args: unknown[]) => console.error(...args);

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: false
});

function sendResponse(id: number | string, result: any, error?: any) {
  const response = {
    jsonrpc: "2.0",
    id,
    ...(error ? { error } : { result })
  };
  process.stdout.write(JSON.stringify(response) + "\n");
}

rl.on("line", async (line) => {
  if (!line.trim()) return;
  try {
    const req: JSONRPCRequest = JSON.parse(line);
    const { id, method, params } = req;

    switch (method) {
      case "initialize":
        sendResponse(id, {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "notulic-core-mcp", version: "0.1.0" }
        });
        break;

      case "tools/list":
        sendResponse(id, {
          tools: [
            {
              name: "transcribe_media",
              description: "Transcribe recording (video/audio file or YouTube link) and generate structured minutes (Markdown & PDF), transcripts, and subtitles.",
              inputSchema: {
                type: "object",
                properties: {
                  input: { type: "string", description: "Path to video/audio file or YouTube link" },
                  slides: { type: "string", description: "Path to slide deck (.ppt, .pptx) or PDF for context (optional)." },
                  visualContext: {
                    type: "string",
                    enum: ["video_frames", "slides_only", "both"],
                    description: "Visual source when full-media notes are explicitly requested. Use slides_only with a deck to avoid redundant video-frame tokens.",
                  },
                  notesFromTranscript: {
                    type: "boolean",
                    description: "Default true. Build notes from the completed transcript, avoiding a second full-media AI upload and reducing token use.",
                  },
                  outputDir: { type: "string", description: "Custom output directory path (optional)" },
                  aiMode: { type: "string", enum: ["standard", "caveman", "rtk"], description: "AI token optimization mode" },
                  extractScreenshots: {
                    type: "boolean",
                    default: false,
                    description: "When explicitly true, save sampled screenshots and send them as bounded visual context for transcript-first notes."
                  },
                  screenshotSceneThreshold: {
                    type: "number",
                    default: 0.12,
                    minimum: 0.01,
                    maximum: 0.9,
                    description: "Scene-change sensitivity for slide detection. Lower catches more changes. Each detected change is included in the screenshot PDF and AI context."
                  },
                  includeSubtitle: {
                    type: "boolean",
                    default: false,
                    description: "Generate subtitle.srt. Disabled by default because a long subtitle response can cause timeouts."
                  },
                  chunkMinutes: {
                    type: "integer",
                    default: 15,
                    minimum: 1,
                    maximum: 30,
                    description: "Minutes per audio chunk used for robust transcript generation."
                  }
                },
                required: ["input"]
              }
            }
          ]
        });
        break;

      case "tools/call":
        if (params?.name === "transcribe_media") {
          const args = params.arguments || {};
          const result = await processNotulicMedia({
            input: args.input,
            slides: args.slides,
            outputDir: args.outputDir,
            aiMode: args.aiMode || "standard",
            notesFromTranscript: args.notesFromTranscript !== false,
            visualContext: args.visualContext || "video_frames",
            extractScreenshots: args.extractScreenshots === true,
            screenshotSceneThreshold: args.screenshotSceneThreshold ?? 0.12,
            includeSubtitle: args.includeSubtitle === true,
            transcriptChunkMinutes: args.chunkMinutes ?? 15
          });

          sendResponse(id, {
            content: [
              {
                type: "text",
                text: JSON.stringify(result, null, 2)
              }
            ]
          });
        } else {
          sendResponse(id, null, { code: -32601, message: `Tool not found: ${params?.name}` });
        }
        break;

      default:
        sendResponse(id, null, { code: -32601, message: `Method not found: ${method}` });
        break;
    }
  } catch (err: any) {
    // Parsing error
  }
});
