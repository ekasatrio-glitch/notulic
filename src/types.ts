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
  STT_PROVIDER?: "xai" | "gemini";
  STT_API_KEY?: string;
  STT_BASE_URL?: string;
  STT_MODEL?: string;
  DEEPGRAM_API_KEY?: string;
  DEEPGRAM_BASE_URL?: string;
  DEEPGRAM_MODEL?: string;
  DEEPGRAM_LANGUAGE?: string;
  VISION_API_KEY?: string;
  VISION_BASE_URL?: string;
  VISION_MODEL?: string;
  NOTES_API_KEY?: string;
  NOTES_BASE_URL?: string;
  NOTES_MODEL?: string;
  CACHE_MAX_GB?: string;
  CACHE_TTL_DAYS?: string;
  MIN_FREE_DISK_GB?: string;
}
