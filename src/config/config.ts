import dotenv from 'dotenv';

dotenv.config();

export type AppCheckMode = 'off' | 'monitor' | 'enforce';

/**
 * How artworks are made after `POST /artworks` answers:
 * - `off` (default): new artworks are refused with 503.
 * - `inline`: in this process, for local development only. Cloud Run stops
 *   the CPU after a response, so the work would not finish there.
 * - `tasks`: by Cloud Tasks, which calls `/internal/artworks/run`.
 */
export type ArtworkJobsMode = 'off' | 'inline' | 'tasks';

type Config = {
  port: number;
  nodeEnv: string;
  geminiApiKey: string;
  geminiImageModel: string;
  geminiTimeoutMs: number;
  geminiVideoModel: string;
  geminiVideoTimeoutMs: number;
  dailyGenerationLimit: number;
  artworkPrice: number;
  artworkJobs: ArtworkJobsMode;
  artworkTasksQueue: string;
  artworkTasksLocation: string;
  /** Full URL of `/internal/artworks/run` on the Cloud Run service. */
  artworkTasksUrl: string;
  /**
   * The service account that signs the calls from Cloud Tasks. It must be
   * the account that the Cloud Run service itself uses.
   */
  artworkTasksServiceAccount: string;
  /** How many feedback messages a user can send in one UTC day. */
  feedbackDailyLimit: number;
  /** The Gmail account that sends a copy of each feedback to itself. */
  feedbackMailUser: string;
  /** An app password of that account. Without it, no copies are sent. */
  feedbackMailPassword: string;
  ffmpegPath: string;
  gifsiclePath: string;
  appCheckMode: AppCheckMode;
  firestoreEmulator: string;
  firebaseProjectId: string;
  firebaseStorageBucket: string;
  storageBaseUrl: string;
  revenueCatApiKey: string;
  revenueCatProjectId: string;
  revenueCatWebhookAuth: string;
  revenueCatTimeoutMs: number;
  /** User IDs that get credits for test purchases on the website. */
  purchaseTesters: string[];
};

function parseAppCheckMode(value: string | undefined): AppCheckMode {
  return value === 'off' || value === 'enforce' ? value : 'monitor';
}

function parseList(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

function parseArtworkJobsMode(value: string | undefined): ArtworkJobsMode {
  return value === 'inline' || value === 'tasks' ? value : 'off';
}

const config: Config = {
  port: Number(process.env.PORT) || 8080,
  nodeEnv: process.env.NODE_ENV || 'development',
  geminiApiKey: process.env.GEMINI_API_KEY ?? '',
  geminiImageModel: process.env.GEMINI_IMAGE_MODEL ?? 'gemini-nano-banana-2.1',
  geminiTimeoutMs: Number(process.env.GEMINI_TIMEOUT_MS) || 50_000,
  geminiVideoModel: process.env.GEMINI_VIDEO_MODEL ?? 'gemini-omni-1.2-flash',
  geminiVideoTimeoutMs: Number(process.env.GEMINI_VIDEO_TIMEOUT_MS) || 150_000,
  dailyGenerationLimit: Number(process.env.DAILY_GENERATION_LIMIT) || 30,
  artworkPrice: Number(process.env.ARTWORK_PRICE) || 6,
  artworkJobs: parseArtworkJobsMode(process.env.ARTWORK_JOBS),
  artworkTasksQueue: process.env.ARTWORK_TASKS_QUEUE ?? 'artworks',
  artworkTasksLocation: process.env.ARTWORK_TASKS_LOCATION ?? 'europe-west1',
  artworkTasksUrl: process.env.ARTWORK_TASKS_URL ?? '',
  artworkTasksServiceAccount: process.env.ARTWORK_TASKS_SERVICE_ACCOUNT ?? '',
  feedbackDailyLimit: Number(process.env.FEEDBACK_DAILY_LIMIT) || 5,
  feedbackMailUser: process.env.FEEDBACK_MAIL_USER ?? '',
  feedbackMailPassword: process.env.FEEDBACK_MAIL_PASSWORD ?? '',
  ffmpegPath: process.env.FFMPEG_PATH ?? 'ffmpeg',
  gifsiclePath: process.env.GIFSICLE_PATH ?? 'gifsicle',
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
  purchaseTesters: parseList(process.env.PURCHASE_TESTERS),
};

export default config;
