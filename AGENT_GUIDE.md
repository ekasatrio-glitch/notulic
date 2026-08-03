# Notulic Core for Hermes Agent

This is the canonical integration guide for running Notulic as a local MCP stdio server under NousResearch Hermes Agent.

## Architecture

Hermes starts short MCP calls while a detached Notulic worker handles long recordings:

```text
Hermes/Telegram -> MCP stdio -> persistent job -> detached worker
                                      |              |
                                      |              +-> xAI STT
                                      |                  Deepgram fallback
                                      |                  Gemini visual analysis
                                      |                  DeepSeek text-only notes
                                      +-> status/result files
```

The worker survives MCP idle recycling. Only one media job may run at a time on a small VPS.

## MCP Tools

- `notulic_start_job`: validates input and starts one detached job. Save the returned `jobId`.
- `notulic_get_status`: returns bounded stage/chunk progress without transcript content.
- `notulic_get_result`: returns output paths, provider/model usage, and costs after completion.
- `notulic_cancel_job`: sends `SIGTERM` to the worker process group and marks the job cancelled.
- `notulic_doctor`: checks dependencies, disk, provider configuration, and the active job without API requests.

Hermes registers these as `mcp_notulic_<tool-name>`.

## Server Requirements

- Node.js 22+
- FFmpeg and ffprobe
- pnpm for installation/build
- yt-dlp only for YouTube/web inputs
- 8 GB free disk by default
- 2-4 GB swap recommended for a 2 GB VPS

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm test
node dist/core/cli.js doctor
```

## Filesystem Policy

Use dedicated roots and run Hermes/Notulic as a non-root user:

```text
/opt/notulic                 application
/srv/notulic/inbox           approved local inputs
/srv/notulic/output          generated deliverables
/srv/notulic/state           persistent async job state
/srv/notulic/cache           transcript and visual-context cache
~/.notulic/cache             transcript cache
```

`NOTULIC_INPUT_ROOTS` is a comma-separated allowlist. Local media and slides are resolved with `realpath`; symlinks escaping a root are rejected. MCP accepts an `outputName`, not an arbitrary output path. URLs must use HTTPS and match `NOTULIC_ALLOWED_URL_HOSTS`.

## Secrets

Rotate every key previously exposed in chat. Store new keys in `~/.hermes/.env` with mode `0600`:

```bash
NOTULIC_XAI_API_KEY=replace-me
NOTULIC_DEEPGRAM_API_KEY=replace-me
NOTULIC_GEMINI_API_KEY=replace-me
NOTULIC_DEEPSEEK_API_KEY=replace-me
```

Never put API keys in MCP tool arguments, recordings, source control, or Telegram messages.

## Hermes Configuration

Add this to `~/.hermes/config.yaml`:

```yaml
mcp_servers:
  notulic:
    command: "/usr/bin/node"
    args:
      - "--max-old-space-size=768"
      - "/opt/notulic/dist/core/mcp.js"
    connect_timeout: 30
    timeout: 60
    idle_timeout_seconds: 300
    max_lifetime_seconds: 86400
    supports_parallel_tool_calls: false
    tools:
      include:
        - notulic_start_job
        - notulic_get_status
        - notulic_get_result
        - notulic_cancel_job
        - notulic_doctor
      prompts: false
      resources: false
    env:
      NOTULIC_STATE_DIR: "/srv/notulic/state"
      NOTULIC_CACHE_DIR: "/srv/notulic/cache"
      NOTULIC_INPUT_ROOTS: "/srv/notulic/inbox"
      NOTULIC_OUTPUT_ROOT: "/srv/notulic/output"
      NOTULIC_ALLOWED_URL_HOSTS: "youtube.com,www.youtube.com,youtu.be"
      STT_PROVIDER: "xai"
      STT_API_KEY: "${NOTULIC_XAI_API_KEY}"
      STT_BASE_URL: "https://api.x.ai/v1"
      DEEPGRAM_API_KEY: "${NOTULIC_DEEPGRAM_API_KEY}"
      DEEPGRAM_BASE_URL: "https://api.deepgram.com/v1"
      DEEPGRAM_MODEL: "nova-3"
      DEEPGRAM_LANGUAGE: "id"
      VISION_API_KEY: "${NOTULIC_GEMINI_API_KEY}"
      VISION_MODEL: "your-gemini-flash-model-with-image-and-pdf-support"
      NOTES_API_KEY: "${NOTULIC_DEEPSEEK_API_KEY}"
      NOTES_BASE_URL: "https://api.deepseek.com"
      NOTES_MODEL: "deepseek-v4-flash"
      CACHE_MAX_GB: "10"
      CACHE_TTL_DAYS: "7"
      MIN_FREE_DISK_GB: "8"
```

Reload MCP from Hermes using `/reload-mcp`, then call `notulic_doctor` before starting paid work.

## Telegram Workflow

Example request:

```text
Process /srv/notulic/inbox/genetics.mp4 with Notulic. Generate complete notes,
transcript, and subtitles without screenshots. Save it as genetics-lecture.
```

Hermes should:

1. Call `notulic_start_job` once and retain the `jobId`.
2. Poll `notulic_get_status` at a reasonable interval, not continuously.
3. Call `notulic_get_result` after `completed`.
4. Report file paths and costs; do not paste the full transcript into chat.
5. Ask before cancelling an active job.

Use an idempotency key based on the Telegram message ID to avoid duplicate paid jobs after retries.

## Job State and Recovery

Job JSON and logs are stored under `NOTULIC_STATE_DIR/jobs` with restrictive permissions. Job files never contain provider credentials or full transcript content. State writes use temporary-file plus atomic rename.

After Hermes/MCP restarts:

- completed results remain queryable;
- a live worker remains active;
- a dead worker is marked `WORKER_CRASHED`;
- stale queued jobs are marked failed after the startup grace period;
- transcript cache remains reusable.

## Output

Completed jobs may produce:

```text
notulen.md
notulen.pdf
transkrip.txt
subtitle.srt
process.json
screenshots/                       optional
screenshots_perubahan_slide.pdf    optional
```

The spoken transcript is the primary source for notes. Clinical stories, practical experience, examples, warnings, and Q&A remain mandatory even when absent from slides.

DeepSeek is text-only in this pipeline. Slide PDFs and screenshots are sent only to Gemini Vision. Gemini returns structured visual text, which is cached and appended to the transcript prompt. DeepSeek never receives image URLs, PDF binary, audio, or base64.

## Troubleshooting

- Tool missing: run `pnpm build`, check absolute MCP path, then `/reload-mcp`.
- Job rejected: inspect `notulic_doctor`; only one active job is allowed.
- Path rejected: move input under `NOTULIC_INPUT_ROOTS` and avoid escaping symlinks.
- xAI quota exhausted: configure Deepgram; fallback activates only for quota/billing/rate-limit errors.
- Notes fail: verify DeepSeek key/model and endpoint.
- PDF missing: Markdown may still be valid; inspect the worker log and Chromium dependencies.
- Worker crash: inspect `NOTULIC_STATE_DIR/jobs/<jobId>.log` locally. Do not send logs publicly without checking for sensitive lecture content.

## Upgrade and Rollback

Before upgrade, preserve the previous release directory. Build and test the new checkout, update the MCP path atomically (or switch a `/opt/notulic-current` symlink), reload MCP, and run doctor. Roll back by restoring the previous path and reloading MCP. Persistent state, cache, inbox, and output must live outside the application checkout.
