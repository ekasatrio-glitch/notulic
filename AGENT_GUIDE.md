# 📑 PEDOMAN RESMI & DOKUMENTASI NOTULIC CORE UNTUK AI AGENT

Dokumen ini adalah **pedoman resmi (canonical guide)** untuk **AI Agent** (Hermes Agent, LLM Worker, atau sistem otomatisasi server lainnya) dalam mengintegrasikan, mengoperasikan, dan mengolah notulensi media dengan **Notulic Core Engine**.

---

## 🚨 1. INSTRUKSI KRUSIAL UNTUK AI AGENT

> [!IMPORTANT]
> **1. PERMINTAAN API KEY (NO HARDCODED TOKENS):**
> Paket Notulic Core **TIDAK menyertakan API Key / Token**.
> - Apabila `GEMINI_API_KEY` belum diset di environment server Anda, **AI Agent WAJIB secara otomatis meminta/meminta konfirmasi (prompt request) API Key dari pengguna** sebelum memproses media.
> - Setelah pengguna memberikan API Key, AI Agent dapat menyimpannya ke environment: `export GEMINI_API_KEY="kunci-gemini-pengguna"` atau meneruskannya via opsi SDK: `{ apiKey: "kunci-gemini-pengguna" }`.

> [!TIP]
> **2. INSTRUKSI BACA KODE LENGKAP (FULL CODEBASE INSPECTION):**
> Apabila Hermes Agent membutuhkan pemahaman mendalam mengenai alur ekstraksi visual slide, pembentukan PDF, penyesuaian prompt AI, atau penanganan format media khusus, **Hermes Agent DIPERINTAHKAN UNTUK MEMBACA SOURCE CODE LENGKAP** pada lokasi berikut:
> - `src/core/index.ts` — Main Core SDK Engine (`processNotulicMedia`).
> - `src/services/ai.ts` — Multimodal Visual Frame Extraction (FFmpeg scene detection + Gemini upload/inline).
> - `src/utils/pdfConverter.ts` — Generator PDF Notulensi Akademik Resmi berbasis HTML/Puppeteer.
> - `src/utils/downloader.ts` — Penanganan otomatis unduhan link YouTube/Web via `yt-dlp`.
> - `src/services/aiOptimizer.ts` — Modul Prompt Optimizer (*Caveman Mode* & *RTK Token Killer*).
> - `src/prompts/` — Template prompt lengkap (`SYSTEM_PROMPT.md`, `NOTULEN_FORMAT_LECTURE.md`, `NOTULEN_FORMAT_MEETING.md`, `SECURITY_RULES.md`).

---

## 🛠 2. PRASYARAT SERVER & DEPENDENSI

Sebelum me-run Notulic Core, pastikan server memenuhi dependensi berikut:

1. **Node.js (v20+)** & **pnpm / npm**:
   ```bash
   node -v # minimal v20+
   ```
2. **FFmpeg** (Wajib untuk kompresi audio & ekstraksi slide frame):
   ```bash
   sudo apt update && sudo apt install -y ffmpeg
   ```
3. **yt-dlp** (Opsional - untuk memproses URL YouTube/Web):
   ```bash
   pip install yt-dlp --break-system-packages
   ```

---

## 💻 3. 3 METODE EKSEKUSI OLEH HERMES AGENT

---

### METODE A: Programmatic SDK (Node.js/TypeScript)

```typescript
import { processNotulicMedia, type NotulicCoreOptions } from "./dist/core/index.js";

async function execute() {
  const options: NotulicCoreOptions = {
    input: "/path/to/video.mp4",        // File lokal atau URL YouTube
    slides: "/path/to/slide.pdf",       // PDF slide (opsional)
    outputDir: "/path/to/output_folder",// Folder output (opsional)
    apiKey: process.env.GEMINI_API_KEY,  // Gemini API Key
    aiMode: "caveman",                  // 'standard' | 'caveman' (hemat 30-50% token) | 'rtk'
    outputs: {
      notulen: true,
      transkrip: true,
      subtitle: true
    },
    extractScreenshots: true
  };

  const result = await processNotulicMedia(options);

  if (result.requiresApiKey) {
    console.log("REQUEST_API_KEY_TO_USER: GEMINI_API_KEY tidak ditemukan. Harap minta masukan API Key dari pengguna.");
    return;
  }

  if (result.success) {
    console.log("Output Notulen MD:", result.files.notulenMd);
    console.log("Output Notulen PDF:", result.files.notulenPdf);
    console.log("Output Transkrip:", result.files.transkripTxt);
    console.log("Output Subtitle:", result.files.subtitleSrt);
  } else {
    console.error("Gagal:", result.error);
  }
}
```

---

### METODE B: Headless CLI (Output JSON)

```bash
node dist/core/cli.js \
  --input "/path/to/rekaman.mp4" \
  --slides "/path/to/slide.pdf" \
  --output "/path/to/hasil" \
  --ai-mode caveman \
  --json
```

**Output JSON stdout:**
```json
{
  "success": true,
  "recordingName": "rekaman",
  "outputDir": "/path/to/hasil",
  "files": {
    "notulenMd": "/path/to/hasil/notulen.md",
    "notulenPdf": "/path/to/hasil/notulen.pdf",
    "transkripTxt": "/path/to/hasil/transkrip.txt",
    "subtitleSrt": "/path/to/hasil/subtitle.srt",
    "screenshotsDir": "/path/to/hasil/screenshots",
    "processJson": "/path/to/hasil/process.json"
  },
  "tokenUsage": {
    "promptTokens": 383673,
    "completionTokens": 32993,
    "totalTokens": 418811
  },
  "costUsd": {
    "inputCostUsd": 0.1151,
    "outputCostUsd": 0.0825,
    "totalCostUsd": 0.1976
  },
  "durationSeconds": 1475
}
```

---

### METODE C: Model Context Protocol (MCP Server over Stdio)

Daftarkan `dist/core/mcp.js` di konfigurasi MCP server Hermes Agent:

```json
{
  "mcpServers": {
    "notulic": {
      "command": "node",
      "args": ["/path/to/notulic-core/dist/core/mcp.js"]
    }
  }
}
```

**Tool ID:** `transcribe_media`

---

## 📦 4. MANIFEST & STRUKTUR FILE DALAM ARSIP ZIP (`notulic-core-latest.zip`)

Untuk memastikan konsistensi pada setiap pembaruan (*update*), arsip ZIP `notulic-core-latest.zip` disaring secara khusus dengan aturan:

### ⚠️ Aturan Exclude (Di-ignore dari ZIP):
- `data/` *(Direktori media & hasil tidak ikut di-zip)*
- `website/` *(Website/landing page di-ignore, hanya fokus pada core)*
- `.git/` *(Metadata git di-ignore)*
- `node_modules/` *(Node modules di-ignore)*

### 📂 Struktur Lengkap File dalam `notulic-core-latest.zip`:

```
notulic-core-latest.zip
├── dist/                          <-- Javascript Terkompilasi Siap Run
│   ├── core/
│   │   ├── index.js               <-- Main Core SDK Entrypoint
│   │   ├── cli.js                 <-- Headless CLI Runner (--json)
│   │   ├── mcp.js                 <-- MCP Server Protocol
│   │   ├── index.d.ts
│   │   ├── cli.d.ts
│   │   └── mcp.d.ts
│   ├── services/
│   │   ├── ai.js                  <-- Multimodal Gemini Engine
│   │   ├── aiOptimizer.js         <-- Caveman & RTK Compressor
│   │   ├── recorder.js
│   │   ├── gdrive.js
│   │   └── output.js
│   ├── utils/
│   │   ├── pdfConverter.js        <-- Generator PDF Notulensi
│   │   ├── downloader.js          <-- yt-dlp Handler
│   │   ├── media.js               <-- FFmpeg Media Helper
│   │   ├── pricing.js
│   │   ├── config.js
│   │   └── ffmpeg.js
│   ├── commands/                  <-- CLI Commands
│   ├── server/                    <-- Server Backend API
│   ├── index.js                   <-- CLI Main Entrypoint
│   └── types.js
├── src/                           <-- Source Code TypeScript
│   ├── core/
│   │   ├── index.ts               <-- Core SDK Source
│   │   ├── cli.ts                 <-- Core CLI Source
│   │   └── mcp.ts                 <-- Core MCP Source
│   ├── services/                  <-- Services Source
│   ├── utils/                     <-- Utilities Source
│   ├── commands/                  <-- Commands Source
│   ├── prompts/                   <-- Template Prompt AI Markdown
│   │   ├── GENERAL_RULES.md
│   │   ├── NOTULEN_FORMAT_LECTURE.md
│   │   ├── NOTULEN_FORMAT_MEETING.md
│   │   ├── NOTULEN_INSTRUCTIONS.md
│   │   ├── SECURITY_RULES.md
│   │   ├── SUBTITLE_INSTRUCTIONS.md
│   │   ├── SYSTEM_PROMPT.md
│   │   └── TRANSKRIP_INSTRUCTIONS.md
│   ├── server/                    <-- Server API Source
│   ├── index.ts
│   └── types.ts
├── .env.example                   <-- Template Environment Variable
├── package.json                   <-- Dependensi & Binary Exports
├── pnpm-lock.yaml                 <-- Lockfile pnpm
├── pnpm-workspace.yaml
├── tsconfig.json                  <-- Konfigurasi TypeScript
├── AGENT_GUIDE.md                  <-- Dokumen Pedoman Resmi Ini
└── README.md                      <-- README Dokumentasi Umum
```

---
**Dokumentasi resmi Notulic Core Engine Siap Digunakan!**
