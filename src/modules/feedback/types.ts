import type { FeedbackTopic } from './feedback.utils.js';

export type Feedback = {
  userId: string;
  topic: FeedbackTopic;
  message: string;
  /** Where to answer, or null if the user gave no address. */
  email: string | null;
  appVersion: string;
  build: string;
  systemVersion: string;
  deviceModel: string;
};

/** The fields of `users/{uid}` that count feedback. */
export type FeedbackQuota = {
  /** UTC day of `feedbackCount`, as YYYY-MM-DD. */
  feedbackDate: string;
  feedbackCount: number;
};
