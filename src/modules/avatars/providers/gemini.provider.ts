import {
  FinishReason,
  GoogleGenAI,
  HarmBlockThreshold,
  HarmCategory,
  Modality,
  type GenerateContentResponse,
  type SafetySetting,
} from '@google/genai';

import config from '@/config/config.js';
import {
  ContentPolicyError,
  ServiceUnavailableError,
} from '@/utils/errors/ApiErrors.js';

export type GeneratedImage = {
  bytes: Buffer;
  mimeType: string;
};

export const SAFETY_SETTINGS: SafetySetting[] = [
  {
    category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
    threshold: HarmBlockThreshold.BLOCK_LOW_AND_ABOVE,
  },
  {
    category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,
    threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
  },
  {
    category: HarmCategory.HARM_CATEGORY_HARASSMENT,
    threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
  },
  {
    category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
    threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE,
  },
];

/**
 * Finish reasons that mean Gemini refused the prompt or the image: safety
 * filters, prohibited content, and copyrighted characters (recitation).
 */
const BLOCKED_FINISH_REASONS: ReadonlySet<string> = new Set([
  FinishReason.SAFETY,
  FinishReason.BLOCKLIST,
  FinishReason.PROHIBITED_CONTENT,
  FinishReason.SPII,
  FinishReason.RECITATION,
  FinishReason.IMAGE_SAFETY,
  FinishReason.IMAGE_PROHIBITED_CONTENT,
  FinishReason.IMAGE_RECITATION,
]);

let client: GoogleGenAI | undefined;

/**
 * One client for the process. Retries are off: a retried image request can
 * be billed twice, and the app already offers Try again.
 */
const gemini = () => {
  client ??= new GoogleGenAI({
    apiKey: config.geminiApiKey,
    httpOptions: {
      timeout: config.geminiTimeoutMs,
      retryOptions: { attempts: 1 },
    },
  });
  return client;
};

const describe = (error: unknown) =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);

const isBlocked = (response: GenerateContentResponse) => {
  if (response.promptFeedback?.blockReason) return true;
  const finishReason = response.candidates?.[0]?.finishReason;
  return finishReason !== undefined && BLOCKED_FINISH_REASONS.has(finishReason);
};

/**
 * Generates one square image with a Gemini image model (Nano Banana).
 * A refusal by Gemini's safety system becomes ContentPolicyError; a failed
 * request becomes ServiceUnavailableError, so the client can offer a retry.
 */
export const generateImage = async (
  prompt: string,
): Promise<GeneratedImage[]> => {
  let response: GenerateContentResponse;
  try {
    response = await gemini().models.generateContent({
      model: config.geminiImageModel,
      contents: prompt,
      config: {
        responseModalities: [Modality.IMAGE],
        imageConfig: { aspectRatio: '1:1', imageSize: '1K' },
        safetySettings: SAFETY_SETTINGS,
      },
    });
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn('[gemini] request failed:', describe(error));
    throw new ServiceUnavailableError(
      'Avatar generation is temporarily unavailable. Please try again.',
    );
  }

  if (isBlocked(response)) {
    throw new ContentPolicyError(
      'This avatar was blocked by the safety filter. Try a different description.',
    );
  }

  return (response.candidates?.[0]?.content?.parts ?? []).flatMap((part) => {
    const data = part.inlineData?.data;
    const mimeType = part.inlineData?.mimeType ?? '';
    if (typeof data !== 'string' || !mimeType.startsWith('image/')) return [];
    return [{ bytes: Buffer.from(data, 'base64'), mimeType }];
  });
};
