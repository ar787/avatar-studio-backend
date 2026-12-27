import { BadRequestError } from '@/utils/errors/ApiErrors.js';
import type { Feedback } from './types.js';

export const FEEDBACK_TOPICS = ['idea', 'problem', 'other'] as const;

export type FeedbackTopic = (typeof FEEDBACK_TOPICS)[number];

export const FEEDBACK_MAX_LENGTH = 1000;

const EMAIL_MAX_LENGTH = 254;
const EMAIL_PATTERN =
  /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:".]+$/;
const APP_DETAIL_MAX_LENGTH = 40;

const segmenter = new Intl.Segmenter();

/** Counts characters as the app does, so one emoji is one character. */
const characterCount = (text: string) =>
  Array.from(segmenter.segment(text)).length;

const isFeedbackTopic = (value: unknown): value is FeedbackTopic =>
  typeof value === 'string' &&
  (FEEDBACK_TOPICS as readonly string[]).includes(value);

const parseMessage = (value: unknown) => {
  const message = typeof value === 'string' ? value.trim() : '';
  if (message === '') {
    throw new BadRequestError('message is required');
  }
  if (characterCount(message) > FEEDBACK_MAX_LENGTH) {
    throw new BadRequestError(
      `message must be at most ${FEEDBACK_MAX_LENGTH} characters`,
    );
  }
  return message;
};

const parseEmail = (value: unknown) => {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new BadRequestError('email must be text');
  }
  const email = value.trim();
  if (email === '') return null;
  if (email.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(email)) {
    throw new BadRequestError('email is not a valid address');
  }
  return email;
};

/** An app detail that is wrong is not a reason to refuse the feedback. */
const parseAppDetail = (value: unknown) =>
  typeof value === 'string'
    ? value.replace(/\s+/g, ' ').trim().slice(0, APP_DETAIL_MAX_LENGTH)
    : '';

/** Returns the feedback in a request body, or throws. */
export const parseFeedback = (
  body: Record<string, unknown>,
): Omit<Feedback, 'userId'> => {
  if (!isFeedbackTopic(body.topic)) {
    throw new BadRequestError(
      `topic must be one of: ${FEEDBACK_TOPICS.join(', ')}`,
    );
  }
  return {
    topic: body.topic,
    message: parseMessage(body.message),
    email: parseEmail(body.email),
    appVersion: parseAppDetail(body.appVersion),
    build: parseAppDetail(body.build),
    systemVersion: parseAppDetail(body.systemVersion),
    deviceModel: parseAppDetail(body.deviceModel),
  };
};
