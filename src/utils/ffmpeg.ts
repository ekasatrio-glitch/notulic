import { execSync } from "node:child_process";
import os from "node:os";

export function checkFfmpeg(): boolean {
  try {
    execSync("ffmpeg -version", { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

export function listAudioSources(): string[] {
  const platform = os.platform();
  try {
    if (platform === "linux") {
      const out = execSync("pactl list short sources", { encoding: "utf-8" });
      return out
        .trim()
        .split("\n")
        .filter((l) => l.length > 0)
        .map((l) => {
          const parts = l.split("\t");
          const name = parts[1] ?? "unknown";
          const isMonitor = name.includes(".monitor");
          return `${parts[0]}\t${name}${isMonitor ? " ← system audio" : ""}`;
        });
    }
    if (platform === "darwin") {
      const out = execSync(
        'ffmpeg -f avfoundation -list_devices true -i "" 2>&1 || true',
        { encoding: "utf-8" },
      );
      return out
        .split("\n")
        .filter((l) => l.includes("audio"))
        .map((l) => l.trim());
    }
    // Windows
    const out = execSync(
      'ffmpeg -f dshow -list_devices true -i dummy 2>&1 || true',
      { encoding: "utf-8", shell: "cmd.exe" },
    );
    return out
      .split("\n")
      .filter((l) => l.includes("audio") || l.includes("Audio"))
      .map((l) => l.trim());
  } catch {
    return [];
  }
}

/**
 * Auto-detect a monitor/loopback source for system audio capture on Linux.
 * Falls back to "default" if no monitor found.
 */
export function detectMonitorSource(): string {
  const platform = os.platform();
  if (platform !== "linux") return "default";

  try {
    const out = execSync("pactl list short sources", { encoding: "utf-8" });
    const monitor = out
      .split("\n")
      .find((l) => l.includes(".monitor"));
    if (monitor) {
      return monitor.split("\t")[1];
    }
  } catch {}
  return "default";
}
