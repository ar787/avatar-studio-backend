import {
  vi,
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  type MockInstance,
} from 'vitest';

const mockGenerateContent = vi.hoisted(() => vi.fn());
const mockGoogleGenAI = vi.hoisted(() =>
  vi.fn(function GoogleGenAI() {
    return { models: { generateContent: mockGenerateContent } };
  }),
);

vi.mock('@google/genai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@google/genai')>()),
  GoogleGenAI: mockGoogleGenAI,
}));

vi.mock('@/config/config.js', () => ({
  default: {
    geminiApiKey: 'gemini-test-key',
    geminiImageModel: 'gemini-nano-banana-2.1',
    geminiTimeoutMs: 1000,
  },
}));

import { SAFETY_SETTINGS, generateImage } from './gemini.provider.js';
import {
  ContentPolicyError,
  ServiceUnavailableError,
} from '@/utils/errors/ApiErrors.js';

const imagePart = (text: string, mimeType = 'image/png') => ({
  inlineData: { data: Buffer.from(text).toString('base64'), mimeType },
});

const respond = (parts: unknown[], finishReason = 'STOP') => ({
  candidates: [{ content: { parts }, finishReason }],
});

let consoleWarn: MockInstance;

beforeEach(() => {
  mockGenerateContent.mockReset();
  consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('generateImage', () => {
  it('asks the image model for one square image and decodes it', async () => {
    mockGenerateContent.mockResolvedValue(respond([imagePart('png-bytes')]));

    const images = await generateImage('a wolf');

    expect(images).toEqual([
      { bytes: Buffer.from('png-bytes'), mimeType: 'image/png' },
    ]);
    expect(mockGenerateContent).toHaveBeenCalledWith({
      model: 'gemini-nano-banana-2.1',
      contents: 'a wolf',
      config: {
        responseModalities: ['IMAGE'],
        imageConfig: { aspectRatio: '1:1', imageSize: '1K' },
        safetySettings: SAFETY_SETTINGS,
      },
    });
  });

  it('sends a reference picture before the prompt and keeps the shape', async () => {
    mockGenerateContent.mockResolvedValue(respond([imagePart('jpeg')]));

    await generateImage('the same wolf', {
      aspectRatio: '9:16',
      reference: { bytes: Buffer.from('wolf'), mimeType: 'image/webp' },
    });

    expect(mockGenerateContent).toHaveBeenCalledWith(
      expect.objectContaining({
        contents: [
          {
            inlineData: {
              data: Buffer.from('wolf').toString('base64'),
              mimeType: 'image/webp',
            },
          },
          { text: 'the same wolf' },
        ],
        config: expect.objectContaining({
          imageConfig: { aspectRatio: '9:16', imageSize: '1K' },
        }),
      }),
    );
  });

  it('creates one client with the API key, a timeout and no retries', async () => {
    mockGenerateContent.mockResolvedValue(respond([imagePart('a')]));

    await generateImage('a wolf');
    await generateImage('a fox');

    expect(mockGoogleGenAI).toHaveBeenCalledTimes(1);
    expect(mockGoogleGenAI).toHaveBeenCalledWith({
      apiKey: 'gemini-test-key',
      httpOptions: { timeout: 1000, retryOptions: { attempts: 1 } },
    });
  });

  it('blocks sexual content at the low threshold and the rest at medium', () => {
    expect(SAFETY_SETTINGS).toEqual([
      {
        category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT',
        threshold: 'BLOCK_LOW_AND_ABOVE',
      },
      {
        category: 'HARM_CATEGORY_HATE_SPEECH',
        threshold: 'BLOCK_MEDIUM_AND_ABOVE',
      },
      {
        category: 'HARM_CATEGORY_HARASSMENT',
        threshold: 'BLOCK_MEDIUM_AND_ABOVE',
      },
      {
        category: 'HARM_CATEGORY_DANGEROUS_CONTENT',
        threshold: 'BLOCK_MEDIUM_AND_ABOVE',
      },
    ]);
  });

  it('keeps only image parts and their MIME types', async () => {
    mockGenerateContent.mockResolvedValue(
      respond([
        { text: 'Here is your avatar.' },
        imagePart('jpeg-bytes', 'image/jpeg'),
        { inlineData: { data: 'AAAA', mimeType: 'application/pdf' } },
      ]),
    );

    await expect(generateImage('a wolf')).resolves.toEqual([
      { bytes: Buffer.from('jpeg-bytes'), mimeType: 'image/jpeg' },
    ]);
  });

  it.each([
    ['no candidates', {}],
    ['a text-only answer', respond([{ text: 'I can only describe it.' }])],
    ['a finished answer with no image', respond([], 'NO_IMAGE')],
  ])('returns no images for %s', async (_, response) => {
    mockGenerateContent.mockResolvedValue(response);

    await expect(generateImage('a wolf')).resolves.toEqual([]);
  });

  it('turns a blocked prompt into ContentPolicyError', async () => {
    mockGenerateContent.mockResolvedValue({
      promptFeedback: { blockReason: 'SAFETY' },
    });

    await expect(generateImage('a wolf')).rejects.toThrow(ContentPolicyError);
  });

  it.each([
    'SAFETY',
    'BLOCKLIST',
    'PROHIBITED_CONTENT',
    'SPII',
    'RECITATION',
    'IMAGE_SAFETY',
    'IMAGE_PROHIBITED_CONTENT',
    'IMAGE_RECITATION',
  ])('turns finish reason %s into ContentPolicyError', async (reason) => {
    mockGenerateContent.mockResolvedValue(respond([], reason));

    await expect(generateImage('a wolf')).rejects.toThrow(ContentPolicyError);
  });

  it('turns a failed request into ServiceUnavailableError without leaking details', async () => {
    mockGenerateContent.mockRejectedValue(
      new Error('got status: 400 Bad Request. API key not valid'),
    );

    const error = await generateImage('a wolf').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect((error as Error).message).not.toContain('API key');
    expect(consoleWarn).toHaveBeenCalledWith(
      '[gemini] request failed:',
      'Error: got status: 400 Bad Request. API key not valid',
    );
  });
});
