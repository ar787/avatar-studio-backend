import nodemailer from 'nodemailer';

import config from '@/config/config.js';
import type { FeedbackTopic } from '../feedback.utils.js';
import type { Feedback } from '../types.js';

const SEND_TIMEOUT_MS = 5_000;
const SUBJECT_MAX_LENGTH = 60;

const TOPIC_NAMES: Record<FeedbackTopic, string> = {
  idea: 'Idea',
  problem: 'Problem',
  other: 'Other',
};

const subjectOf = ({ topic, message }: Feedback) => {
  const characters = Array.from(message.replace(/\s+/g, ' '));
  const start = characters.slice(0, SUBJECT_MAX_LENGTH).join('');
  const end = characters.length > SUBJECT_MAX_LENGTH ? '…' : '';
  return `[${TOPIC_NAMES[topic]}] ${start}${end}`;
};

/**
 * The email copy of one feedback message, as plain text. The address of the
 * user is also in the text, because Gmail can ignore the reply address of an
 * email that comes from the same account.
 */
export const feedbackMail = (feedbackId: string, feedback: Feedback) => ({
  from: { name: 'MyProfileAvatar feedback', address: config.feedbackMailUser },
  to: config.feedbackMailUser,
  ...(feedback.email === null ? {} : { replyTo: feedback.email }),
  subject: subjectOf(feedback),
  text: [
    feedback.message,
    '',
    '----',
    `Answer to: ${feedback.email ?? 'the user gave no address'}`,
    `App: ${feedback.appVersion} (${feedback.build})`,
    `iOS: ${feedback.systemVersion}`,
    `Device: ${feedback.deviceModel}`,
    `User ID: ${feedback.userId}`,
    `Feedback ID: ${feedbackId}`,
  ].join('\n'),
});

/**
 * Sends the copy from the app mailbox to itself. Does nothing when the
 * mailbox is not set up.
 */
export const sendFeedbackMail = async (
  feedbackId: string,
  feedback: Feedback,
): Promise<void> => {
  if (!config.feedbackMailUser || !config.feedbackMailPassword) return;

  const transport = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: {
      user: config.feedbackMailUser,
      pass: config.feedbackMailPassword,
    },
  });

  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(Object.assign(new Error('Timeout'), { code: 'ETIMEDOUT' })),
      SEND_TIMEOUT_MS,
    );
  });

  try {
    await Promise.race([
      transport.sendMail(feedbackMail(feedbackId, feedback)),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
    transport.close();
  }
};
