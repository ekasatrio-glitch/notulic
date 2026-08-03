import fs from "node:fs";
import path from "node:path";
import chalk from "chalk";
import ora from "ora";
import { launch, getStream } from "puppeteer-stream";
import { transcribeCommand } from "./transcribe.js";

interface BotCommandOptions {
  duration?: string; // in minutes
}

export async function botCommand(url: string, options: BotCommandOptions): Promise<void> {
  const durationMin = parseInt(options.duration || "60", 10);
  const durationMs = durationMin * 60 * 1000;
  
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const tempDir = path.join(process.cwd(), ".notulic", "temp");
  if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir, { recursive: true });
  }
  
  const audioFile = path.join(tempDir, `bot-audio-${timestamp}.webm`);

  console.log(chalk.bold("\nStarting Headless Bot...\n"));
  const spinner = ora("Opening browser and joining meeting...").start();

  let browser: any;
  try {
    browser = await launch({
      headless: false, // Default false to allow Google Login popup/debug
      defaultViewport: { width: 1280, height: 720 },
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--window-size=1280,720']
    });

    const page = await browser.newPage();
    
    // Auto grant permissions for mic/camera if asked by Meet
    const context = browser.defaultBrowserContext();
    await context.overridePermissions(url, ['microphone', 'camera', 'notifications']);

    await page.goto(url, { waitUntil: "networkidle2" });
    
    spinner.succeed("Meeting page loaded successfully.");
    console.log(chalk.dim("  If prompted to login (Google/Microsoft), please log in manually in the browser window."));
    console.log(chalk.dim("  The bot will automatically record audio. Close the browser when finished."));
    
    const recordSpinner = ora(`Recording audio (Max ${durationMin} minutes)...`).start();

    const stream = await getStream(page as any, { audio: true, video: false });
    const fileStream = fs.createWriteStream(audioFile);
    stream.pipe(fileStream);

    return new Promise((resolve) => {
      // Wait for duration or until browser disconnects
      const stopRecording = async () => {
        try {
          await stream.destroy();
          recordSpinner.succeed("Recording completed.");
          if (browser) await browser.close();
        } catch (e) {}
        
        console.log(chalk.bold("\nStarting Transcription...\n"));
        await transcribeCommand(audioFile, {});
        resolve();
      };

      setTimeout(stopRecording, durationMs);

      browser.on('disconnected', stopRecording);
    });

  } catch (err: any) {
    spinner.fail("Failed to run bot");
    console.error(chalk.red(`Error: ${err.message}`));
    if (browser) await browser.close();
    process.exit(1);
  }
}
