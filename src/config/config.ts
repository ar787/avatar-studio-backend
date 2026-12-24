import dotenv from 'dotenv';

dotenv.config();

export type AppCheckMode = 'off' | 'monitor' | 'enforce';

type Config = {
  port: number;
  nodeEnv: string;
  geminiApiKey: string;
  geminiImageModel: string;
  geminiTimeoutMs: number;
  dailyGenerationLimit: number;
  appCheckMode: AppCheckMode;
  firestoreEmulator: string;
  firebaseProjectId: string;
  firebaseStorageBucket: string;
  storageBaseUrl: string;
  revenueCatApiKey: string;
  revenueCatProjectId: string;
  revenueCatWebhookAuth: string;
  revenueCatTimeoutMs: number;
};

function parseAppCheckMode(value: string | undefined): AppCheckMode {
  return value === 'off' || value === 'enforce' ? value : 'monitor';
}

const config: Config = {
  port: Number(process.env.PORT) || 8080,
  nodeEnv: process.env.NODE_ENV || 'development',
  geminiApiKey: process.env.GEMINI_API_KEY ?? '',
  geminiImageModel: process.env.GEMINI_IMAGE_MODEL ?? 'gemini-nano-banana-2.1',
  geminiTimeoutMs: Number(process.env.GEMINI_TIMEOUT_MS) || 50_000,
  dailyGenerationLimit: Number(process.env.DAILY_GENERATION_LIMIT) || 30,
  appCheckMode: parseAppCheckMode(process.env.APP_CHECK_MODE),
  firestoreEmulator: process.env.FIRESTORE_EMULATOR_HOST ?? '',
  firebaseStorageBucket: process.env.FIREBASE_STORAGE_BUCKET ?? '',
  firebaseProjectId: process.env.FIREBASE_PROJECT_ID ?? '',
  storageBaseUrl:
    process.env.NODE_ENV === 'development'
      ? `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}/v0/b`
      : `https://firebasestorage.googleapis.com/v0/b`,
  revenueCatApiKey: process.env.REVENUECAT_API_KEY ?? '',
  revenueCatProjectId: process.env.REVENUECAT_PROJECT_ID ?? '',
  revenueCatWebhookAuth: process.env.REVENUECAT_WEBHOOK_AUTH ?? '',
  revenueCatTimeoutMs: Number(process.env.REVENUECAT_TIMEOUT_MS) || 10_000,
};

export default config;
