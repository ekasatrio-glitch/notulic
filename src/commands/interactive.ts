import chalk from "chalk";
import { select, input, confirm } from "@inquirer/prompts";
import fs from "node:fs";
import path from "node:path";
import { recordCommand } from "./record.js";
import { transcribeCommand } from "./transcribe.js";
import { listCommand } from "./list.js";
import { deleteCommand } from "./delete.js";
import { configCommand } from "./config.js";
import { setupWizard } from "./setup.js";
import { getApiKey } from "../utils/config.js";
import { checkFfmpeg, listAudioSources } from "../utils/ffmpeg.js";
import { listRecordings } from "../services/recorder.js";
import { isUrl } from "../utils/downloader.js";

const BANNER = `
${chalk.bold.cyan("╔══════════════════════════════════════════╗")}
${chalk.bold.cyan("║")}  ${chalk.bold("Notulic.ai by Docobyte")} ${chalk.dim("v0.1.0")}           ${chalk.bold.cyan("║")}
${chalk.bold.cyan("║")}  ${chalk.dim("Record • Transcribe • Generate Notes")}     ${chalk.bold.cyan("║")}
${chalk.bold.cyan("╚══════════════════════════════════════════╝")}
`;

export async function interactiveMode(): Promise<void> {
  console.log(BANNER);

  // First-run check
  const apiKey = getApiKey();
  if (!apiKey) {
    console.log(chalk.yellow("  Warning: Gemini API Key is not configured.\n"));
    const runSetup = await confirm({
      message: "Would you like to set it up now?",
      default: true,
    });
    if (runSetup) {
      await setupWizard();
    } else {
      console.log(chalk.dim("\n  You can set it later using: notulic config set GEMINI_API_KEY=xxx\n"));
    }
  }

  // Status bar
  const ffmpegOk = checkFfmpeg();
  const hasKey = !!getApiKey();
  const recordingCount = listRecordings().length;

  console.log(chalk.dim("  Status:"));
  console.log(`    ffmpeg: ${ffmpegOk ? chalk.green("installed") : chalk.red("not found")}`);
  console.log(`    API Key: ${hasKey ? chalk.green("configured") : chalk.red("not set")}`);
  console.log(`    Recordings: ${chalk.cyan(String(recordingCount))}`);
  console.log();

  // Main menu loop
  while (true) {
    const action = await select({
      message: "What would you like to do?",
      choices: [
        {
          name: "Record - Record meeting/lecture audio and screen",
          value: "record",
        },
        {
          name: "Transcribe - Generate minutes from audio/video",
          value: "transcribe",
        },
        {
          name: "List - View all recording sessions",
          value: "list",
        },
        {
          name: "Delete - Delete a recording session",
          value: "delete",
        },
        {
          name: "Config - Manage settings",
          value: "config",
        },
        {
          name: "Exit",
          value: "exit",
        },
      ],
    });

    switch (action) {
      case "record":
        await interactiveRecord();
        break;
      case "transcribe":
        await interactiveTranscribe();
        break;
      case "list":
        listCommand();
        break;
      case "delete":
        await interactiveDelete();
        break;
      case "config":
        await interactiveConfig();
        break;
      case "exit":
        console.log(chalk.dim("\n  Goodbye!\n"));
        process.exit(0);
    }

    console.log(); // spacing between actions
  }
}

async function interactiveRecord(): Promise<void> {
  if (!checkFfmpeg()) {
    console.error(chalk.red("\n  ffmpeg not found. Please install it first:\n"));
    console.error(chalk.dim("    sudo apt install ffmpeg\n"));
    return;
  }

  const name = await input({
    message: "Recording name:",
    default: `session-${new Date().toISOString().slice(0, 10)}`,
    validate: (v) => (v.trim().length > 0 ? true : "Name cannot be empty"),
  });

  // Audio source selection
  const sources = listAudioSources();
  let source: string | undefined;

  if (sources.length > 0) {
    const sourceChoices = [
      { name: "Auto-detect (recommended)", value: "__auto__" },
      ...sources.map((s) => {
        const parts = s.split("\t");
        const sourceName = parts[1] || parts[0];
        return { name: `  ${s}`, value: sourceName.replace(" ← system audio", "").trim() };
      }),
    ];

    const selectedSource = await select({
      message: "Select audio source:",
      choices: sourceChoices,
    });
    if (selectedSource !== "__auto__") {
      source = selectedSource;
    }
  }

  const mode = await select({
    message: "Recording Mode:",
    choices: [
      { name: "Audio Only (Requires manual PDF slide input for presentation context)", value: "audio" },
      { name: "Video + Audio (Automatic screen recording of speaker & slides)", value: "video" },
    ],
  });

  // Slides (Only ask if mode is audio)
  let slides: string | undefined;
  if (mode === "audio") {
    const hasSlides = await confirm({
      message: "Do you have presentation slides (PDF)?",
      default: false,
    });

    if (hasSlides) {
      slides = await input({
        message: "Path to slides file (PDF/image):",
        validate: (v) => {
          if (!v.trim()) return "Path cannot be empty";
          if (!fs.existsSync(v.trim())) return `File not found: ${v}`;
          return true;
        },
      });
    }
  }

  // Auto-transcribe option
  const autoTranscribe = await confirm({
    message: "Auto-transcribe after recording completes?",
    default: true,
  });

  console.log(chalk.dim("\n  Starting recording...\n"));

  // Pass to record command
  await recordCommand({
    name: name.trim(),
    slides,
    source,
    autoTranscribe,
    mode: mode as "audio" | "video",
  });
}

async function interactiveTranscribe(): Promise<void> {
  const apiKey = getApiKey();
  if (!apiKey) {
    console.log(chalk.red("\n  API Key is not configured."));
    const runSetup = await confirm({ message: "Setup now?", default: true });
    if (runSetup) await setupWizard();
    else return;
  }

  const recordings = listRecordings();

  const sourceType = await select({
    message: "Audio / Video source:",
    choices: [
      { name: "From YouTube link / Web URL", value: "url" as const },
      ...(recordings.length > 0
        ? [{ name: "From existing recording", value: "recording" as const }]
        : []),
      { name: "From local media file (import)", value: "file" as const },
    ],
  });

  let audioFile: string | undefined;
  let slides: string | undefined;
  let isVideoSource = false;

  let wantVideo = false;

  if (sourceType === "url") {
    audioFile = await input({
      message: "YouTube / Web link URL (e.g. https://www.youtube.com/watch?v=UNTM_eaBito):",
      validate: (v) => {
        if (!v.trim()) return "URL cannot be empty";
        if (!isUrl(v.trim())) return "Invalid URL. Example: https://www.youtube.com/watch?v=...";
        return true;
      },
    });

    const formatChoice = await select({
      message: "Format to download from link:",
      choices: [
        { name: "Video MP4 (Recommended: preserves visual video, slide & speaker details for AI)", value: "mp4" },
        { name: "Audio MP3 (Fast & lightweight)", value: "mp3" },
      ],
    });

    wantVideo = formatChoice === "mp4";
    isVideoSource = wantVideo;
  } else if (sourceType === "recording") {
    const choices = recordings.map((r) => {
      const date = new Date(r.createdAt).toLocaleDateString("en-US");
      const dur = r.duration ? ` (${Math.floor(r.duration / 60)}m ${r.duration % 60}s)` : "";
      const status = r.transcribed ? chalk.green(" [done]") : "";
      return {
        name: `${r.name} - ${date}${dur}${status}`,
        value: r,
      };
    });

    const selected = await select({
      message: "Select recording:",
      choices,
    });

    audioFile = selected.audioPath;
    slides = selected.slidesPath;
  } else {
    audioFile = await input({
      message: "Path to media file (mp4/wav/mp3/etc):",
      validate: (v) => {
        if (!v.trim()) return "Path cannot be empty";
        if (!fs.existsSync(v.trim())) return `File not found: ${v}`;
        return true;
      },
    });
    if (audioFile && /\.(mp4|mkv|mov|webm|avi)$/i.test(audioFile)) {
      isVideoSource = true;
    }
  }

  // Slides override
  if (!slides) {
    const hasSlides = await confirm({
      message: "Do you have presentation slides (PDF)?",
      default: false,
    });
    if (hasSlides) {
      slides = await input({
        message: "Path to slides file (PDF):",
        validate: (v) => {
          if (!v.trim()) return "Path cannot be empty";
          if (!fs.existsSync(v.trim())) return `File not found: ${v}`;
          return true;
        },
      });
    }
  } else {
    console.log(chalk.dim(`  Slides: ${slides}`));
    const changeSlides = await confirm({
      message: "Change slides?",
      default: false,
    });
    if (changeSlides) {
      slides = await input({
        message: "Path to new slides file:",
        validate: (v) => {
          if (!v.trim()) return "Path cannot be empty";
          if (!fs.existsSync(v.trim())) return `File not found: ${v}`;
          return true;
        },
      });
    }
  }

  // Screenshot extraction preference
  let extractScreenshots = false;
  if (isVideoSource) {
    extractScreenshots = await confirm({
      message: "Extract slide screenshots from video into screenshots/ folder?",
      default: false,
    });
  }

  // Output path
  const customOutput = await confirm({
    message: "Custom output directory?",
    default: false,
  });

  let outputPath: string | undefined;
  if (customOutput) {
    const defaultName = isUrl(audioFile!) ? "link_transcription" : path.basename(audioFile!, path.extname(audioFile!));
    outputPath = await input({
      message: "Output directory:",
      default: `./data/${defaultName}`,
    });
  }

  // AI Token Optimization Mode Selection
  const aiModeChoice = await select({
    message: "AI Token Optimization Mode:",
    choices: [
      { name: "Standard (Full detailed prompt templates)", value: "standard" as const },
      { name: "Caveman Mode (Ultra-dense prompt optimization, saves 30-50% tokens)", value: "caveman" as const },
      { name: "RTK Mode (Rust Token Killer - Context whitespace & header pruning)", value: "rtk" as const },
    ],
  });

  // Google Drive upload prompt
  const uploadGDrive = await confirm({
    message: "Upload generated folder to Google Drive upon completion?",
    default: false,
  });

  console.log();

  await transcribeCommand(audioFile, {
    slides,
    output: outputPath,
    screenshots: extractScreenshots,
    video: wantVideo,
    gdrive: uploadGDrive,
    aiMode: aiModeChoice,
  });
}

async function interactiveDelete(): Promise<void> {
  const recordings = listRecordings();

  if (recordings.length === 0) {
    console.log(chalk.yellow("\n  No recordings found to delete.\n"));
    return;
  }

  const choices = recordings.map((r) => {
    const date = new Date(r.createdAt).toLocaleDateString("en-US");
    const dur = r.duration ? ` (${Math.floor(r.duration / 60)}m ${r.duration % 60}s)` : "";
    return {
      name: `${r.name} - ${date}${dur}`,
      value: r.name,
    };
  });

  const selected = await select({
    message: "Select recording to delete:",
    choices,
  });

  const sure = await confirm({
    message: `Are you sure you want to delete "${selected}"? The audio file will also be deleted.`,
    default: false,
  });

  if (sure) {
    deleteCommand(selected);
  } else {
    console.log(chalk.dim("  Cancelled.\n"));
  }
}

async function interactiveConfig(): Promise<void> {
  const action = await select({
    message: "Config:",
    choices: [
      { name: "Set API Key", value: "apikey" },
      { name: "View all settings", value: "show" },
      { name: "Set output language", value: "language" },
      { name: "Back", value: "back" },
    ],
  });

  switch (action) {
    case "apikey":
      await setupWizard();
      break;
    case "show":
      configCommand("get");
      break;
    case "language": {
      const lang = await select({
        message: "Minutes language:",
        choices: [
          { name: "Bahasa Indonesia", value: "id" },
          { name: "English", value: "en" },
          { name: "Auto (follow speaker's language)", value: "auto" },
        ],
      });
      configCommand("set", `LANGUAGE=${lang}`);
      break;
    }
    case "back":
      break;
  }
}
