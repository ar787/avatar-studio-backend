import { GoogleGenAI } from '@google/genai';

import config from './config.js';

let client: GoogleGenAI | undefined;

/**
 * One client for the process. Retries are off: a retried image request can
 * be billed twice, and the app already offers Try again.
 */
export const gemini = () => {
  client ??= new GoogleGenAI({
    apiKey: config.geminiApiKey,
    httpOptions: {
      timeout: config.geminiTimeoutMs,
      retryOptions: { attempts: 1 },
    },
  });
  return client;
};
