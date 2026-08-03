import { input, select } from "@inquirer/prompts";
import chalk from "chalk";
import { loadConfig, saveConfig } from "../utils/config.js";

export async function setupWizard(): Promise<void> {
  console.log(chalk.bold("\nNotulic.ai by Docobyte Setup\n"));
  
  const provider = await select({
    message: "Select AI Provider:",
    choices: [
      { name: "Google Gemini (Direct API Studio)", value: "gemini" },
      { name: "9Router (OpenAI-compatible multi-model gateway)", value: "9router" }
    ]
  });

  const config = loadConfig();

  if (provider === "gemini") {
    console.log(chalk.dim("\n  Get a free API Key at: https://aistudio.google.com/apikey\n"));
    const apiKey = await input({
      message: "Enter your Google Gemini API Key:",
      validate: (v) => (v.trim().length > 0 ? true : "API Key cannot be empty"),
    });
    config.GEMINI_API_KEY = apiKey.trim();
    // Clear custom endpoint settings to use native Gemini
    delete config.API_BASE_URL;
    delete config.MODEL_NAME;
  } else {
    console.log(chalk.dim("\n  Use keys and models configured at: https://9router.com\n"));
    const apiKey = await input({
      message: "Enter your 9Router API Key:",
      validate: (v) => (v.trim().length > 0 ? true : "API Key cannot be empty"),
    });
    const model = await input({
      message: "Enter model name:",
      default: "google/gemini-2.5-flash",
    });
    config.GEMINI_API_KEY = apiKey.trim();
    config.API_BASE_URL = "http://localhost:20128/v1";
    config.MODEL_NAME = model.trim();
  }

  saveConfig(config);
  console.log(chalk.green("\nSetup complete! Configuration saved successfully.\n"));
}
