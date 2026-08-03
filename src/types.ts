export interface RecordingMeta {
  name: string;
  audioPath: string;
  slidesPath?: string;
  createdAt: string;
  duration?: number;
  transcribed?: boolean;
  outputPath?: string;
  type?: "audio" | "video";
}

export interface TranscribeOptions {
  audioPath: string;
  slidesPath?: string;
  outputPath?: string;
  language?: string;
}

export interface AppConfig {
  GEMINI_API_KEY?: string;
  LANGUAGE?: string;
  RECORDINGS_DIR?: string;
  OUTPUTS_DIR?: string;
  API_BASE_URL?: string;
  MODEL_NAME?: string;
}

