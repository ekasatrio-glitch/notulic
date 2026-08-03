# Notulic.ai

> **Intelligent Multi-modal AI Assistant for Meeting & Lecture Minutes Generation**
> Transcribe recordings (video, audio, or YouTube links), align presentation slide context, upload results directly to Google Drive, optimize tokens using AI tools (Caveman, RTK, skills.sh), and automatically produce formal academic/corporate notes (`notulen.md` & `notulen.pdf`), verbatim transcripts (`transkrip.txt`), and subtitles (`subtitle.srt`).

---

## 📋 Daftar Isi (Table of Contents)

1. [Fitur Utama (Key Features)](#-fitur-utama-key-features)
2. [Prasyarat & Tools Pendukung (Prerequisites & Supporting Tools)](#-prasyarat--tools-pendukung-prerequisites--supporting-tools)
3. [Panduan Instalasi Lengkap (Complete Installation Guide)](#-panduan-instalasi-lengkap-complete-installation-guide)
4. [Konfigurasi API Key & Google Drive](#-konfigurasi-api-key--google-drive)
5. [Integrasi Google Drive (Auto-Upload per Folder)](#-integrasi-google-drive-auto-upload-per-folder)
6. [Optimasi AI Tools (Caveman, RTK & skills.sh)](#-optimasi-ai-tools-caveman-rtk--skillssh)
7. [Panduan Penggunaan (Usage Guide)](#-panduan-penggunaan-usage-guide)
   - [Metode 1: Mode Interaktif (Interactive Menu)](#metode-1-mode-interaktif-interactive-menu-direkomendasikan)
   - [Metode 2: Transkripsi Link YouTube / Web](#metode-2-transkripsi-link-youtube--web-url)
   - [Metode 3: Transkripsi File Lokal (Audio/Video)](#metode-3-transkripsi-file-lokal-audiovideo)
   - [Metode 4: Merekam Sesi Langsung (Live Record)](#metode-4-merekam-sesi-langsung-live-recording)
8. [Penjelasan Detail Pemrosesan AI (AI & Analysis Engine Details)](#-penjelasan-detail-pemrosesan-ai-ai--analysis-engine-details)
9. [Format Output yang Dihasilkan](#-format-output-yang-dihasilkan)
10. [Menjalankan Server Web (Web Server Backend)](#-menjalankan-server-web-web-server-backend)

---

## 🌟 Fitur Utama (Key Features)

- **Support Link YouTube & Web Media**: Masukkan link YouTube (misal: `https://www.youtube.com/watch?v=UNTM_eaBito`) langsung untuk diproses tanpa perlu download manual.
- **Upload Otomatis ke Google Drive**: Otomatis mengunggah direktori hasil notulensi per folder (`notulen.md`, `notulen.pdf`, `transkrip.txt`, `subtitle.srt`) langsung ke Google Drive Anda.
- **Optimasi AI (Caveman Mode & RTK Token Killer)**: Mengompresi prompt AI hingga 30-50% lebih sedikit token, menghemat kuota dan biaya API tanpa mengurangi akurasi hasil.
- **Dukungan skills.sh & Agent Skills**: Kompatibel dengan arsitektur agent skill untuk diintegrasikan ke agen AI eksternal.
- **Multimodal AI Analysis (Gemini 3.5 Flash)**: Memproses trek video/audio dan dokumen slide PDF secara simultan.
- **Opsi Hemat Disk (`--no-screenshots`)**: Tetap menghasilkan PDF Notulensi yang lengkap dan kaya akan pembahasan slide/diagram tanpa membengkakkan direktori dengan ribuan file gambar screenshot.
- **Pengenalan Pembicara (Speaker Diarization)**: Otomatis mendeteksi nama pembicara, dosen, penanya, dan struktur diskusi.
- **Export PDF Akademik/Resmi**: Otomatis mengonversi hasil notulen Markdown menjadi dokumen PDF berformat formal akademik.

---

## 🛠 Prasyarat & Tools Pendukung (Prerequisites & Supporting Tools)

Untuk menjalankan Notulic.ai pada komputer/server baru (Linux, macOS, atau Windows), pastikan tools berikut sudah terinstal:

### 1. Node.js (v22 ke atas) & pnpm
- **Fungsi**: Runtime JavaScript/TypeScript untuk menjalankan CLI Notulic.
- **Instalasi**:
  - **Linux / macOS**: Gunakan [NVM](https://github.com/nvm-sh/nvm):
    ```bash
    curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
    nvm install 22
    nvm use 22
    npm install -g pnpm
    ```
  - **Windows**: Download installer dari [nodejs.org](https://nodejs.org/), lalu di Command Prompt/PowerShell jalankan `npm install -g pnpm`.

### 2. FFmpeg
- **Fungsi**: Ekstraksi audio dari video, konversi format audio, dan ekstraksi frame screenshot slide.
- **Instalasi**:
  - **Linux (Ubuntu/Debian)**: `sudo apt update && sudo apt install -y ffmpeg`
  - **macOS**: `brew install ffmpeg`
  - **Windows**: `winget install ffmpeg` atau `choco install ffmpeg`

### 3. yt-dlp
- **Fungsi**: Mengunduh video/audio dari link YouTube atau platform media web lainnya secara otomatis.
- **Instalasi**:
  - **Linux / macOS**: `python3 -m pip install yt-dlp --break-system-packages` atau `sudo apt install -y yt-dlp`
  - **Windows**: `pip install yt-dlp` atau `winget install yt-dlp`

### 4. rclone (Opsional - Untuk Google Drive)
- **Fungsi**: Alternatif pengunggahan folder otomatis ke Google Drive via CLI.
- **Instalasi**: `sudo apt install -y rclone` atau `brew install rclone`.

### 5. Gemini API Key (Google AI Studio)
- **Fungsi**: Kunci API AI untuk analisis multimodal Gemini 3.5 Flash.
- **Cara Mendapatkan**: Dapatkan secara gratis atau berbayar di [Google AI Studio](https://aistudio.google.com/).

---

## 📥 Panduan Instalasi Lengkap (Complete Installation Guide)

```bash
# 1. Clone repository Notulic.ai
git clone https://github.com/docobyte/notulic.ai.git
cd notulic.ai

# 2. Install dependensi pnpm
pnpm install

# 3. Compile TypeScript ke JavaScript (dist/)
pnpm build
```

---

## ⚙️ Konfigurasi API Key & Google Drive

```bash
# Mengeset GEMINI_API_KEY
node dist/index.js config set GEMINI_API_KEY=sk-xxxx-kunci-gemini-anda

# Mengeset Google Drive OAuth / Service Account
node dist/index.js config set GDRIVE_ACCESS_TOKEN=your_access_token
node dist/index.js config set GDRIVE_FOLDER_ID=your_target_google_drive_folder_id
node dist/index.js config set GDRIVE_AUTO_UPLOAD=true
```

### Konfigurasi Hemat Token untuk VPS Kecil

Untuk VPS 2 vCPU / 2 GB RAM, gunakan satu job pada satu waktu, xAI Speech-to-Text untuk audio, lalu model text-only untuk notulen. xAI mencantumkan harga STT REST sekitar `$0.10/jam`; saldo `$9` secara teoritis cukup untuk sekitar 90 jam audio, di luar biaya model Grok untuk notulen.

```bash
# Speech-to-Text xAI resmi menggunakan endpoint /v1/stt tanpa parameter model.
notulic config set STT_PROVIDER=xai
notulic config set STT_API_KEY=xai-your-key
notulic config set STT_BASE_URL=https://api.x.ai/v1

# Fallback otomatis ketika saldo/quota/rate-limit xAI tidak tersedia
notulic config set DEEPGRAM_API_KEY=your-deepgram-key
notulic config set DEEPGRAM_BASE_URL=https://api.deepgram.com/v1
notulic config set DEEPGRAM_MODEL=nova-3
notulic config set DEEPGRAM_LANGUAGE=id

# Notulen text-only langsung melalui xAI
notulic config set NOTES_API_KEY=xai-your-key
notulic config set NOTES_BASE_URL=https://api.x.ai/v1
notulic config set NOTES_MODEL=grok-4.3
```

Atau arahkan tahap notulen ke 9Router lokal:

```bash
notulic config set NOTES_BASE_URL=http://127.0.0.1:20128/v1
notulic config set NOTES_MODEL=your-9router-text-model
notulic config set NOTES_API_KEY=your-router-key-if-required
```

Jangan mengirim audio melalui endpoint chat 9Router. Audio diproses oleh endpoint STT xAI; 9Router hanya menerima transkrip teks. Langganan ChatGPT Plus juga tidak sama dengan kredit OpenAI API.

Jika `DEEPGRAM_API_KEY` dikonfigurasi, Notulic otomatis berpindah dari xAI ke Deepgram ketika xAI mengembalikan error saldo/quota/rate-limit (`402`, `429`, atau `403` terkait billing). Deepgram menggunakan `nova-3`, `language=id`, smart formatting, dan timestamp kata untuk subtitle lokal. Error autentikasi atau audio rusak tidak memicu fallback agar masalah konfigurasi tidak tersembunyi dan dua provider tidak ditagih tanpa alasan. Karena response Deepgram tidak menyertakan biaya tagihan, `process.json` menandai tahap tersebut dengan `costKnown: false`; periksa dashboard Deepgram untuk biaya aktual.

Pipeline hemat:

```text
video/audio → FFmpeg chunk AAC 16 kHz mono → xAI STT
           → transcript cache SHA-256 → transkrip.txt + subtitle.srt lokal
slide/screenshot → Gemini Vision → cache konteks visual teks
transkrip + konteks visual teks → DeepSeek/text-only notes → notulen.md → PDF lokal
```

Provider notes seperti DeepSeek tidak pernah menerima screenshot, PDF, audio, atau base64. Jika slide PDF atau screenshot diaktifkan, Gemini Vision menganalisis visual terlebih dahulu dan hasil teksnya di-cache berdasarkan SHA-256 isi file, model, dan versi prompt. Transkrip tetap menjadi sumber utama; visual hanya melengkapi.

Setiap transkrip di-cache berdasarkan hash isi media, provider, model, dan ukuran chunk. Mengulang pembuatan notulen tidak mentranskripsikan media lagi. `process.json` mencatat biaya dan token per tahap.

Contoh Core CLI:

```bash
node --max-old-space-size=768 dist/core/cli.js \
  --input lecture.mp4 \
  --stt-provider xai \
  --notes-base-url https://api.x.ai/v1 \
  --notes-model grok-4.3 \
  --subtitle \
  --no-screenshots
```

Periksa dependency dan konfigurasi tanpa mengirim request API:

```bash
notulic-core doctor
```

Untuk VPS kecil, jalankan dengan `node --max-old-space-size=768`, pertahankan minimal 8 GB ruang kosong, dan jangan menjalankan dua job bersamaan. Cache default maksimal 10 GB dan file yang lebih tua dari 7 hari dibersihkan otomatis.

### Integrasi Hermes Agent melalui MCP

Notulic menyediakan MCP stdio resmi dengan job asynchronous persisten untuk rekaman panjang dan akses Telegram. Tool yang tersedia adalah `notulic_start_job`, `notulic_get_status`, `notulic_get_result`, `notulic_cancel_job`, dan `notulic_doctor`. Worker media berjalan terpisah dari proses MCP sehingga tidak terhenti ketika koneksi MCP direcycle. Konfigurasi lengkap Hermes, pembatasan path, secret, recovery, dan contoh Telegram tersedia di [`AGENT_GUIDE.md`](./AGENT_GUIDE.md).

---

## ☁️ Integrasi Google Drive (Auto-Upload per Folder)

Notulic mendukung pengunggahan hasil notulen **secara utuh per folder** (`notulen.md`, `notulen.pdf`, `transkrip.txt`, `subtitle.srt`, dan folder `screenshots/`) ke Google Drive.

### Cara Penggunaan:
1. **Lewat CLI dengan flag `--gdrive`**:
   ```bash
   node dist/index.js transcribe "https://www.youtube.com/watch?v=UNTM_eaBito" \
     --slides "data/Bio 4 Gene expression/Bio 4 Gene expression.pdf" \
     --gdrive
   ```
2. **Lewat Menu Interaktif (`pnpm dev`)**:
   Saat pemrosesan selesai, menu akan menanyakan: `Upload generated folder to Google Drive upon completion?` pilih **Yes**.
3. **Menggunakan rclone**:
   Jika `rclone` terkonfigurasi di komputer Anda (dengan remote bernama `gdrive`), Notulic otomatis mendeteksi dan mengunggah folder ke Google Drive secara cepat.

---

## ⚡ Optimasi AI Tools (Caveman, RTK & skills.sh)

Notulic dilengkapi dengan modul **AI Optimizer** (`src/services/aiOptimizer.ts`) untuk menghemat penggunaan token prompt:

### 1. Caveman Mode (`--ai-mode caveman`)
- Mengompresi instruksi prompt sistem menjadi format ultra-padat.
- **Menghemat 30-50% token input** tanpa mengurangi akurasi atau merusak pembatas format `[START_NOTULEN]`.

### 2. RTK Mode (Rust Token Killer) (`--ai-mode rtk`)
- Memangkas baris kosong redundan, spasi ganda, dan header tidak penting dalam konteks prompt.

### 3. Dukungan skills.sh & Agent Skills
- Kompatibel dengan standar agen AI (`skills.sh` / `.agents/skills/`).Notulic dapat dipanggil sebagai agen skill mandiri oleh sistem LLM otomatis.

### Contoh Penggunaan CLI:
```bash
# Menjalankan transkripsi dengan Caveman Mode (Hemat Token Maksimal)
node dist/index.js transcribe "https://www.youtube.com/watch?v=UNTM_eaBito" \
  --slides "data/Bio 4 Gene expression/Bio 4 Gene expression.pdf" \
  --ai-mode caveman
```

---

## 🚀 Panduan Penggunaan (Usage Guide)

### Metode 1: Mode Interaktif (Interactive Menu) [DIREKOMENDASIKAN]

```bash
pnpm dev
# atau
node dist/index.js
```

### Metode 2: Transkripsi Link YouTube / Web URL

```bash
# Link YouTube + Slide PDF + Video MP4 + Upload Google Drive + Caveman Mode
node dist/index.js transcribe "https://www.youtube.com/watch?v=UNTM_eaBito" \
  --slides "data/Bio 4 Gene expression/Bio 4 Gene expression.pdf" \
  --no-screenshots \
  --gdrive \
  --ai-mode caveman \
  --output "./data/hasil_notulen_kuliah"
```

---

## 🧠 Penjelasan Detail Pemrosesan AI

### 1. Video MP4 vs Audio MP3 Saat Download Link
- **Format Video MP4 (`--video`)**: Unduhan memuat seluruh visual rekaman (gerakan dosen, tulisan/diagram di layar video, slide yang tampil pada video, serta nama pembicara). AI Gemini membaca trek video secara penuh.
- **Format Audio MP3**: Unduhan hanya mengambil trek suara. Sangat cepat dan hemat kuota token.

### 2. Pengenalan Pembicara / Diarization
1. **Analisis Akustik Suara**: Mengidentifikasi frekuensi dan nada suara antar pembicara.
2. **Konteks Verbal**: Mendeteksi penyeleksian nama (*"Saya Budi dari kelompok 1..."*).
3. **Konteks Visual Video**: Membaca label nama di layar video/Zoom.

### 3. Opsi Tanpa Screenshot (`--no-screenshots`)
- Ekstraksi gambar screenshot ke disk dilewati, namun **dokumen Notulensi PDF yang dihasilkan TETAP memuat analisis isi kuliah, penjelasan dosen, dan konteks slide/diagram secara utuh dan terstruktur**.

---

## 📄 Format Output yang Dihasilkan

| Nama File | Format | Deskripsi |
| :--- | :--- | :--- |
| `notulen.md` | Markdown | Catatan notulen/perkuliahan terstruktur (Executive Summary, Key Concepts, Detail Pembahasan, Q&A). |
| `notulen.pdf` | PDF Formal | Dokumen PDF resmi siap cetak berformat standar akademik/perusahaan (*Times New Roman, layout rapi*). |
| `transkrip.txt` | Teks Polos | Transkrip percakapan kata-demi-kata (verbatim) lengkap dengan label pembicara. |
| `subtitle.srt` | Subtitle | File subtitle standar SRT yang dapat dimasukkan ke video player. |
| `screenshots/` *(opsional)* | Gambar JPG | Tangkapan layar slide dari video (dilewati jika `--no-screenshots` aktif). |

---

## 💡 Ringkasan Perintah Penting (Quick Cheat-Sheet)

```bash
# Transkripsi YouTube + Slide PDF + Video MP4 + Caveman Mode + Upload GDrive
node dist/index.js transcribe "https://www.youtube.com/watch?v=UNTM_eaBito" \
  --slides "data/Bio 4 Gene expression/Bio 4 Gene expression.pdf" \
  --no-screenshots \
  --ai-mode caveman \
  --gdrive
```
