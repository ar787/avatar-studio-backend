import dotenv from 'dotenv';

dotenv.config();

export type AppCheckMode = 'off' | 'monitor' | 'enforce';

type Config = {
  port: number;
  nodeEnv: string;
  openaiApiKey: string;
  openaiBaseUrl: string;
  openaiImageModel: string;
  openaiImageQuality: string;
  openaiModerationModel: string;
  openaiTimeoutMs: number;
  dailyGenerationLimit: number;
  appCheckMode: AppCheckMode;
  firestoreEmulator: string;
  firebaseProjectId: string;
  firebaseStorageBucket: string;
  storageBaseUrl: string;
};

function parseAppCheckMode(value: string | undefined): AppCheckMode {
  return value === 'off' || value === 'enforce' ? value : 'monitor';
}

const config: Config = {
  port: Number(process.env.PORT) || 8080,
  nodeEnv: process.env.NODE_ENV || 'development',
  openaiApiKey: process.env.OPENAI_API_KEY ?? '',
  openaiBaseUrl: process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1',
  openaiImageModel: process.env.OPENAI_IMAGE_MODEL ?? 'gpt-image-2.6-flare',
  openaiImageQuality: process.env.OPENAI_IMAGE_QUALITY ?? 'low',
  openaiModerationModel:
    process.env.OPENAI_MODERATION_MODEL ?? 'omni-moderation-latest',
  openaiTimeoutMs: Number(process.env.OPENAI_TIMEOUT_MS) || 90_000,
  dailyGenerationLimit: Number(process.env.DAILY_GENERATION_LIMIT) || 30,
  appCheckMode: parseAppCheckMode(process.env.APP_CHECK_MODE),
  firestoreEmulator: process.env.FIRESTORE_EMULATOR_HOST ?? '',
  firebaseStorageBucket: process.env.FIREBASE_STORAGE_BUCKET ?? '',
  firebaseProjectId: process.env.FIREBASE_PROJECT_ID ?? '',
  storageBaseUrl:
    process.env.NODE_ENV === 'development'
      ? `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}/v0/b`
      : `https://firebasestorage.googleapis.com/v0/b`,
};

export default config;
