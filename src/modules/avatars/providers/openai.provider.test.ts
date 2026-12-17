import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

vi.mock('@/config/config.js', () => ({
  default: {
    openaiApiKey: 'sk-test',
    openaiBaseUrl: 'https://api.openai.test/v1',
    openaiImageModel: 'gpt-image-2.6-flare',
    openaiImageQuality: 'low',
    openaiModerationModel: 'omni-moderation-latest',
    openaiTimeoutMs: 1000,
  },
}));

import {
  generateImage,
  isTextFlagged,
  safetyIdentifier,
} from './openai.provider.js';
import {
  ContentPolicyError,
  ServiceUnavailableError,
} from '@/utils/errors/ApiErrors.js';

const fetchMock = vi.fn<typeof fetch>();

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const sentBody = () => {
  const init = fetchMock.mock.calls[0]?.[1];
  return JSON.parse(String(init?.body));
};

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('safetyIdentifier', () => {
  it('is a stable SHA-256 hex digest that hides the uid', () => {
    const id = safetyIdentifier('user-1');

    expect(id).toBe(safetyIdentifier('user-1'));
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    expect(id).not.toContain('user-1');
  });
});

describe('generateImage', () => {
  it('sends the image request and decodes the PNG', async () => {
    fetchMock.mockResolvedValue(
      json(200, {
        data: [{ b64_json: Buffer.from('png-bytes').toString('base64') }],
      }),
    );

    const images = await generateImage('a wolf', 'user-1');

    expect(images.map((image) => image.toString())).toEqual(['png-bytes']);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.openai.test/v1/images/generations');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({
      Authorization: 'Bearer sk-test',
      'Content-Type': 'application/json',
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(sentBody()).toEqual({
      model: 'gpt-image-2.6-flare',
      prompt: 'a wolf',
      n: 1,
      size: '1024x1024',
      quality: 'low',
      output_format: 'png',
      moderation: 'auto',
      safety_identifier: safetyIdentifier('user-1'),
    });
  });

  it('returns no images when the response has none', async () => {
    fetchMock.mockResolvedValue(json(200, { data: [] }));

    await expect(generateImage('a wolf', 'user-1')).resolves.toEqual([]);
  });

  it('turns a safety refusal into ContentPolicyError', async () => {
    fetchMock.mockResolvedValue(
      json(400, { error: { code: 'moderation_blocked', message: 'no' } }),
    );

    await expect(generateImage('a wolf', 'user-1')).rejects.toThrow(
      ContentPolicyError,
    );
  });

  it.each([
    ['a server error', () => json(500, { error: { type: 'server_error' } })],
    [
      'a rate limit',
      () => json(429, { error: { code: 'rate_limit_exceeded' } }),
    ],
    ['a bad API key', () => json(401, { error: { code: 'invalid_api_key' } })],
    ['a non-JSON error', () => new Response('Bad gateway', { status: 502 })],
  ])('turns %s into ServiceUnavailableError', async (_, respond) => {
    fetchMock.mockResolvedValue(respond());

    const error = await generateImage('a wolf', 'user-1').catch((e) => e);

    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect(error.message).not.toContain('sk-test');
    expect(error.message).not.toContain('invalid_api_key');
  });

  it('turns a network failure into ServiceUnavailableError', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    await expect(generateImage('a wolf', 'user-1')).rejects.toThrow(
      ServiceUnavailableError,
    );
  });
});

describe('isTextFlagged', () => {
  it.each([true, false])(
    'returns flagged=%s from the moderation model',
    async (flagged) => {
      fetchMock.mockResolvedValue(json(200, { results: [{ flagged }] }));

      await expect(isTextFlagged('a wolf')).resolves.toBe(flagged);
      expect(fetchMock.mock.calls[0]?.[0]).toBe(
        'https://api.openai.test/v1/moderations',
      );
      expect(sentBody()).toEqual({
        model: 'omni-moderation-latest',
        input: 'a wolf',
      });
    },
  );

  it('fails closed when the result is missing', async () => {
    fetchMock.mockResolvedValue(json(200, { results: [] }));

    await expect(isTextFlagged('a wolf')).rejects.toThrow(
      ServiceUnavailableError,
    );
  });
});
