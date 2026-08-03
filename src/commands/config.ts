import chalk from "chalk";
import { loadConfig, saveConfig } from "../utils/config.js";

export function configCommand(action: string, keyValue?: string): void {
  const isSecret = (key: string) => /(KEY|TOKEN|SECRET|PASSWORD)/i.test(key);
  if (action === "set") {
    if (!keyValue || !keyValue.includes("=")) {
      console.error(chalk.red("Error: Use format KEY=VALUE"));
      console.error(chalk.dim("  Example: notulic config set GEMINI_API_KEY=your_key\n"));
      process.exit(1);
    }

    const [key, ...rest] = keyValue.split("=");
    const value = rest.join("="); // handle values with '=' in them

    const config = loadConfig();
    (config as Record<string, string>)[key] = value;
    saveConfig(config);

    console.log(chalk.green(`${key} set successfully.\n`));
  } else if (action === "get") {
    const config = loadConfig();
    if (keyValue) {
      const value = (config as Record<string, string>)[keyValue];
      if (value) {
        // Mask API keys
        const display = isSecret(keyValue)
          ? value.slice(0, 4) + "..." + value.slice(-4)
          : value;
        console.log(`${keyValue}=${display}`);
      } else {
        console.log(chalk.dim(`${keyValue} is not set.`));
      }
    } else {
      console.log(chalk.bold("\nConfiguration:\n"));
      const entries = Object.entries(config);
      if (entries.length === 0) {
        console.log(chalk.dim("  No configuration set.\n"));
      } else {
        entries.forEach(([k, v]) => {
          const display = isSecret(k)
            ? String(v).slice(0, 4) + "..." + String(v).slice(-4)
            : v;
          console.log(`  ${k}=${display}`);
        });
        console.log();
      }
    }
  } else {
    console.error(chalk.red(`Unknown action: ${action}`));
    console.error(chalk.dim("  Usage: notulic config <set|get> [KEY=VALUE]\n"));
    process.exit(1);
  }
}
