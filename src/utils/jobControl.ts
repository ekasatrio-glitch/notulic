import fs from "node:fs";
import path from "node:path";
import { getConfigDir } from "./config.js";

const LOCK_FILE = path.join(getConfigDir(), "processing.lock");

function processExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function acquireJobLock(): () => void {
  fs.mkdirSync(getConfigDir(), { recursive: true, mode: 0o700 });
  if (fs.existsSync(LOCK_FILE)) {
    try {
      const existing = JSON.parse(fs.readFileSync(LOCK_FILE, "utf8"));
      if (Number.isInteger(existing.pid) && processExists(existing.pid)) {
        throw new Error(`Another Notulic job is active (PID ${existing.pid}). This VPS allows one job at a time.`);
      }
    } catch (error: any) {
      if (error?.message?.includes("Another Notulic job")) throw error;
    }
    fs.rmSync(LOCK_FILE, { force: true });
  }
  fs.writeFileSync(LOCK_FILE, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }), { mode: 0o600 });
  return () => {
    try {
      const current = JSON.parse(fs.readFileSync(LOCK_FILE, "utf8"));
      if (current.pid === process.pid) fs.rmSync(LOCK_FILE, { force: true });
    } catch {}
  };
}
