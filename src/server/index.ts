import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { URL } from 'node:url';
import { processNotulicMedia } from '../core/index.js';

const PORT = parseInt(process.env.SERVER_PORT || '3000', 10);
const HOST = process.env.SERVER_HOST || '127.0.0.1';
const MAX_BODY_BYTES = 1024 * 1024;

/**
 * Reads JSON or form-urlencoded request body
 */
async function getRequestBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      if (Buffer.byteLength(body) + chunk.length > MAX_BODY_BYTES) {
        reject(new Error('Request body exceeds 1 MB limit.'));
        req.destroy();
        return;
      }
      body += chunk.toString();
    });
    req.on('end', () => {
      const contentType = req.headers['content-type'] || '';
      if (contentType.includes('application/json')) {
        try {
          resolve(JSON.parse(body || '{}'));
        } catch {
          resolve({});
        }
      } else if (contentType.includes('application/x-www-form-urlencoded')) {
        const params = new URLSearchParams(body);
        const result: Record<string, string> = {};
        for (const [key, value] of params.entries()) {
          result[key] = value;
        }
        resolve(result);
      } else {
        resolve(body);
      }
    });
    req.on('error', reject);
  });
}

/**
 * Sends JSON response
 */
function sendJson(res: http.ServerResponse, statusCode: number, data: any) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(JSON.stringify(data));
}

/**
 * Handles CORS preflight options request
 */
function handleCors(req: http.IncomingMessage, res: http.ServerResponse): boolean {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    });
    res.end();
    return true;
  }
  return false;
}

export function startServer(port = PORT) {
  const server = http.createServer(async (req, res) => {
    if (handleCors(req, res)) return;

    const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;

    try {
      // 1. Health Check
      if (pathname === '/api/health' && req.method === 'GET') {
        return sendJson(res, 200, { status: 'ok', service: 'Notulic Server', version: '0.1.0' });
      }

      // 2. Direct Process Endpoint
      if (pathname === '/api/process' && req.method === 'POST') {
        const body = await getRequestBody(req);
        const { input, slides, outputDir, aiMode, apiKey } = body;

        if (!input) {
          return sendJson(res, 400, {
            success: false,
            message: 'Input parameter (file path or URL) is required.'
          });
        }

        const result = await processNotulicMedia({
          input,
          slides,
          outputDir,
          aiMode: aiMode || 'standard',
          apiKey: apiKey || process.env.GEMINI_API_KEY
        });

        const status = result.success ? 200 : (result.requiresApiKey ? 401 : 500);
        return sendJson(res, status, result);
      }

      // 404 Route Not Found
      return sendJson(res, 404, { success: false, message: 'Endpoint not found' });
    } catch (error: any) {
      console.error('[Server Error]:', error);
      return sendJson(res, 500, { success: false, message: error.message || 'Internal Server Error' });
    }
  });

  server.listen(port, HOST, () => {
    console.log(`🚀 Notulic Core Server running on http://${HOST}:${port}`);
  });

  return server;
}

// Start server if executed directly
if (process.argv[1]?.endsWith('server/index.js') || process.argv[1]?.endsWith('server/index.ts')) {
  startServer();
}
