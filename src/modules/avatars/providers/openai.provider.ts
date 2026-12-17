import { createHash } from 'node:crypto';

import config from '@/config/config.js';
import {
  ContentPolicyError,
  ServiceUnavailableError,
} from '@/utils/errors/ApiErrors.js';

type OpenAIErrorBody = {
  error?: { code?: unknown; type?: unknown; message?: unknown };
};

/**
 * Hashes a Firebase uid for OpenAI's `safety_identifier`, so OpenAI can act
 * on one abusive user instead of the whole app without seeing the uid.
 */
export const safetyIdentifier = (userId: string) =>
  createHash('sha256').update(userId).digest('hex');

const describe = (error: unknown) =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);

/** Logs the provider failure and returns the error the client sees. */
const unavailable = (detail: string) => {
  // eslint-disable-next-line no-console
  console.warn('[openai] request failed:', detail);
  return new ServiceUnavailableError(
    'Avatar generation is temporarily unavailable. Please try again.',
  );
};

/**
 * Sends a JSON POST to the OpenAI API and returns the parsed body.
 * A refusal by OpenAI's own image safety system becomes ContentPolicyError;
 * every other failure becomes ServiceUnavailableError, so the client can
 * offer a retry.
 */
const postJSON = async (path: string, body: object): Promise<unknown> => {
  let response: Response;
  try {
    response = await fetch(`${config.openaiBaseUrl}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.openaiApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.openaiTimeoutMs),
    });
  } catch (error) {
    throw unavailable(`${path}: ${describe(error)}`);
  }

  const parsed: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const failure = (parsed as OpenAIErrorBody | undefined)?.error;
    if (response.status === 400 && failure?.code === 'moderation_blocked') {
      throw new ContentPolicyError(
        'This avatar was blocked by the safety filter. Try a different description.',
      );
    }
    throw unavailable(
      `${path} returned ${response.status} (${String(
        failure?.code ?? failure?.type ?? 'unknown',
      )})`,
    );
  }
  return parsed;
};

/** Generates one square PNG with the OpenAI Images API. */
export const generateImage = async (
  prompt: string,
  userId: string,
): Promise<Buffer[]> => {
  const body = await postJSON('/images/generations', {
    model: config.openaiImageModel,
    prompt,
    n: 1,
    size: '1024x1024',
    quality: config.openaiImageQuality,
    output_format: 'png',
    moderation: 'auto',
    safety_identifier: safetyIdentifier(userId),
  });

  const data = (body as { data?: unknown } | undefined)?.data;
  if (!Array.isArray(data)) return [];

  return data
    .map((item) => (item as { b64_json?: unknown } | undefined)?.b64_json)
    .filter((encoded): encoded is string => typeof encoded === 'string')
    .map((encoded) => Buffer.from(encoded, 'base64'));
};

/** Checks text with the OpenAI moderation model. Fails closed. */
export const isTextFlagged = async (text: string): Promise<boolean> => {
  const body = await postJSON('/moderations', {
    model: config.openaiModerationModel,
    input: text,
  });

  const results = (body as { results?: unknown } | undefined)?.results;
  const first: unknown = Array.isArray(results) ? results[0] : undefined;
  const flagged = (first as { flagged?: unknown } | undefined)?.flagged;
  if (typeof flagged !== 'boolean') {
    throw unavailable('/moderations returned no result');
  }
  return flagged;
};
