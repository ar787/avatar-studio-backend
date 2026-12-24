import { writeFile } from 'node:fs/promises';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockCreate = vi.hoisted(() => vi.fn());
const mockDownload = vi.hoisted(() =>
  vi.fn<(params: { file: string; downloadPath: string }) => Promise<void>>(),
);
const mockWait = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock('@/config/gemini.js', () => ({
  gemini: () => ({
    interactions: { create: mockCreate },
    files: { download: mockDownload },
  }),
}));
vi.mock('node:timers/promises', () => ({ setTimeout: mockWait }));

import config from '@/config/config.js';
import {
  ContentPolicyError,
  ServiceUnavailableError,
} from '@/utils/errors/ApiErrors.js';
import { generateLoop } from './omni.provider.js';

const PICTURE = { bytes: Buffer.from('picture'), mimeType: 'image/jpeg' };
const URI =
  'https://generativelanguage.googleapis.com/v1beta/files/abc:download';

/** An error as the SDK throws it: the response body is in `error`. */
const apiError = (body: unknown) =>
  Object.assign(new Error('400 Request failed'), { error: body });

const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

beforeEach(() => {
  vi.clearAllMocks();
  mockDownload.mockImplementation(({ downloadPath }) =>
    writeFile(downloadPath, 'mp4-bytes'),
  );
});

describe('generateLoop', () => {
  it('sends the picture as the first and the last frame', async () => {
    mockCreate.mockResolvedValue({ output_video: { uri: URI } });

    await expect(generateLoop(PICTURE, 'Smoke rises.')).resolves.toEqual(
      Buffer.from('mp4-bytes'),
    );

    const image = {
      type: 'image',
      data: PICTURE.bytes.toString('base64'),
      mime_type: 'image/jpeg',
    };
    expect(mockCreate).toHaveBeenCalledExactlyOnceWith(
      {
        model: config.geminiVideoModel,
        input: [image, image, { type: 'text', text: 'Smoke rises.' }],
        response_format: {
          type: 'video',
          aspect_ratio: '9:16',
          resolution: '720p',
          duration: '3s',
          delivery: 'uri',
        },
        store: false,
      },
      {
        timeout_ms: config.geminiVideoTimeoutMs,
        retries: { strategy: 'none' },
      },
    );
    expect(mockDownload).toHaveBeenCalledWith(
      expect.objectContaining({ file: URI }),
    );
  });

  it('uses the video in the answer when there is one', async () => {
    mockCreate.mockResolvedValue({
      output_video: { data: Buffer.from('inline').toString('base64') },
    });

    await expect(generateLoop(PICTURE, 'Smoke rises.')).resolves.toEqual(
      Buffer.from('inline'),
    );
    expect(mockDownload).not.toHaveBeenCalled();
  });

  it('waits until the video can be downloaded', async () => {
    mockCreate.mockResolvedValue({ output_video: { uri: URI } });
    mockDownload.mockRejectedValueOnce(new Error('file is not active'));

    await expect(generateLoop(PICTURE, 'Smoke rises.')).resolves.toEqual(
      Buffer.from('mp4-bytes'),
    );
    expect(mockWait).toHaveBeenCalledTimes(1);
  });

  it('stops when the video never becomes ready', async () => {
    mockCreate.mockResolvedValue({ output_video: { uri: URI } });
    mockDownload.mockRejectedValue(new Error('file is not active'));

    await expect(generateLoop(PICTURE, 'Smoke rises.')).rejects.toThrow(
      ServiceUnavailableError,
    );
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['in the error', { code: 'safety', message: 'Blocked' }],
    ['inside a body', { error: { code: 'content_blocked' } }],
    ['in capital letters', { error: { code: 'PROHIBITED_CONTENT' } }],
  ])('reports a refusal with the code %s', async (_, body) => {
    mockCreate.mockRejectedValue(apiError(body));

    await expect(generateLoop(PICTURE, 'Smoke rises.')).rejects.toThrow(
      ContentPolicyError,
    );
  });

  it('reports a refusal in an answer without a video', async () => {
    mockCreate.mockResolvedValue({
      status: 'failed',
      errors: [{ code: 'image_safety' }],
    });

    await expect(generateLoop(PICTURE, 'Smoke rises.')).rejects.toThrow(
      ContentPolicyError,
    );
  });

  it.each([
    ['a failed request', () => mockCreate.mockRejectedValue(new Error('429'))],
    [
      'an answer without a video',
      () => mockCreate.mockResolvedValue({ status: 'completed' }),
    ],
  ])('turns %s into ServiceUnavailableError', async (_, prepare) => {
    prepare();

    await expect(generateLoop(PICTURE, 'Smoke rises.')).rejects.toThrow(
      ServiceUnavailableError,
    );
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
