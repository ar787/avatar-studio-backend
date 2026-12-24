import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

import config from '@/config/config.js';
import { gemini } from '@/config/gemini.js';
import type { GeneratedImage } from '@/modules/avatars/providers/gemini.provider.js';
import {
  ContentPolicyError,
  ServiceUnavailableError,
} from '@/utils/errors/ApiErrors.js';

/**
 * Error codes of the Interactions API for a refused request:
 * https://ai.google.dev/gemini-api/docs/api-errors
 */
const BLOCKED_CODES: ReadonlySet<string> = new Set([
  'safety',
  'recitation',
  'prohibited_content',
  'spii',
  'blocklist',
  'image_safety',
  'image_prohibited_content',
  'image_recitation',
  'image_other',
  'content_blocked',
]);

const DOWNLOAD_ATTEMPTS = 12;
const DOWNLOAD_RETRY_MS = 5_000;

/** The SDK keeps the response body in `error`: `{ error: { code } }`. */
const errorCode = (value: unknown): string | undefined => {
  if (typeof value !== 'object' || value === null) return undefined;
  if ('code' in value && typeof value.code === 'string') return value.code;
  return 'error' in value ? errorCode(value.error) : undefined;
};

const isBlocked = (error: unknown) =>
  BLOCKED_CODES.has(errorCode(error)?.toLowerCase() ?? '');

const describe = (error: unknown) =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);

const unavailable = (reason: string) => {
  // eslint-disable-next-line no-console
  console.warn('[omni] request failed:', reason);
  return new ServiceUnavailableError(
    'Video generation is temporarily unavailable. Please try again.',
  );
};

const blocked = () =>
  new ContentPolicyError(
    'This video was blocked by the safety filter. Try a different description.',
  );

/** Downloads a generated video. Google needs a moment to make it ready. */
const download = async (uri: string): Promise<Buffer> => {
  const directory = await mkdtemp(path.join(tmpdir(), 'omni-'));
  const downloadPath = path.join(directory, 'video.mp4');
  try {
    for (let attempt = 1; ; attempt += 1) {
      try {
        await gemini().files.download({ file: uri, downloadPath });
        return await readFile(downloadPath);
      } catch (error) {
        if (attempt === DOWNLOAD_ATTEMPTS) throw unavailable(describe(error));
        await wait(DOWNLOAD_RETRY_MS);
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

/**
 * Makes a 3-second loop from a picture with Gemini Omni Flash. The picture
 * is the first frame and the last frame. The result is an MP4 file, 9:16,
 * with sound. There are no retries, because each request costs money.
 */
export const generateLoop = async (
  picture: GeneratedImage,
  prompt: string,
): Promise<Buffer> => {
  const image = {
    type: 'image' as const,
    data: picture.bytes.toString('base64'),
    mime_type: picture.mimeType,
  };

  let interaction;
  try {
    interaction = await gemini().interactions.create(
      {
        model: config.geminiVideoModel,
        input: [image, image, { type: 'text', text: prompt }],
        response_format: {
          type: 'video',
          aspect_ratio: '9:16',
          resolution: '720p',
          duration: '3s',
          delivery: 'uri',
        },
        // Google does not keep the description and the picture.
        store: false,
      },
      {
        timeout_ms: config.geminiVideoTimeoutMs,
        retries: { strategy: 'none' },
      },
    );
  } catch (error) {
    if (isBlocked(error)) throw blocked();
    throw unavailable(describe(error));
  }

  const video = interaction.output_video;
  if (video?.data) return Buffer.from(video.data, 'base64');
  if (video?.uri) return download(video.uri);

  if (interaction.errors?.some(isBlocked)) throw blocked();
  throw unavailable(`no video, status ${interaction.status}`);
};
