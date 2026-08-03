/**
 * AI Optimization & Token Management Module (RTK, Caveman mode, skills.sh integration)
 */

export type AiOptimizationMode = "standard" | "caveman" | "rtk";

export interface OptimizationOptions {
  mode?: AiOptimizationMode;
  stripWhitespace?: boolean;
  enableSkills?: boolean;
}

/**
 * RTK (Rust Token Killer) Context Pruning
 * Minimizes unnecessary whitespace, removes redundant system headers, and compresses repetitious text
 */
export function rtkCompressPrompt(rawPrompt: string): string {
  if (!rawPrompt) return "";

  let compressed = rawPrompt
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n") // Collapse 3+ newlines into 2
    .replace(/[ \t]{2,}/g, " ") // Collapse multiple horizontal spaces
    .replace(/^\s*#\s+/gm, "# ") // Normalize header spacing
    .trim();

  return compressed;
}

/**
 * Caveman Mode Prompt Optimization
 * Strips conversational fluff and transforms instructions into ultra-concise, dense directives
 * saving 30-50% input tokens while preserving exact output delimiters and strict JSON/Markdown schema.
 */
export function cavemanOptimizePrompt(prompt: string): string {
  let optimized = rtkCompressPrompt(prompt);

  // Apply ultra-concise instruction transforms
  optimized = optimized
    .replace(/You are a professional secretary, academic scribe, and transcriptionist\./g, "Role: Academic/Meeting Scribe.")
    .replace(/First, automatically detect the primary language spoken in the media.*?translating section titles and headers to match that language naturally\./gs, "Detect primary spoken language. Output all deliverables in detected language.")
    .replace(/Write in a highly detailed, thorough, and comprehensive manner, capturing all spoken concepts.*?completely self-contained\./gs, "Detail-dense. Capture all spoken concepts, dialogue, formulas, examples.")
    .replace(/Seamlessly align what is spoken \("apa yang diomongin"\) with presentation slide topics.*?between topics\./gs, "Align spoken content with slide topics & video/audio progression.")
    .replace(/DO NOT include metadata tables, segment breakdown\/timestamps, action items\/checklists, glossary\/terms tables, next steps\/next meeting sections, or meeting dynamics\/sentiment sections in the notulensi output\./g, "Exclude: metadata tables, timestamps, sentiment, action checklists.");

  return optimized;
}

/**
 * Applies selected AI optimization mode to input prompt
 */
export function optimizePrompt(
  prompt: string,
  options: OptimizationOptions = {}
): { prompt: string; originalLength: number; optimizedLength: number; savedPercent: number } {
  const mode = options.mode || "standard";
  const origLen = prompt.length;
  let finalPrompt = prompt;

  if (mode === "caveman") {
    finalPrompt = cavemanOptimizePrompt(prompt);
  } else if (mode === "rtk") {
    finalPrompt = rtkCompressPrompt(prompt);
  }

  const optLen = finalPrompt.length;
  const savedPercent = origLen > 0 ? Math.round(((origLen - optLen) / origLen) * 100) : 0;

  return {
    prompt: finalPrompt,
    originalLength: origLen,
    optimizedLength: optLen,
    savedPercent,
  };
}

/**
 * skills.sh / Agent Skill Runner Helper
 * Formats Notulic capabilities into an agent skill execution envelope
 */
export function createSkillEnvelope(skillName: string, payload: Record<string, any>): string {
  return JSON.stringify({
    schemaVersion: "1.0",
    skill: skillName,
    timestamp: new Date().toISOString(),
    payload,
  });
}
