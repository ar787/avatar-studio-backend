import config from '@/config/config.js';
import { utcDay } from '@/modules/users/service/user.service.js';
import { TooManyRequestsError } from '@/utils/errors/ApiErrors.js';
import * as feedbackRepo from '../feedback.repository.js';
import { parseFeedback } from '../feedback.utils.js';
import type { FeedbackQuota } from '../types.js';
import { sendFeedbackMail } from './feedback-mail.service.js';

/** Counts one more message for today, or throws at the daily limit. */
export const countFeedback = (
  quota: FeedbackQuota,
  today: string,
  dailyLimit: number,
): FeedbackQuota => {
  const sentToday = quota.feedbackDate === today ? quota.feedbackCount : 0;
  if (sentToday >= dailyLimit) {
    throw new TooManyRequestsError(
      'Daily feedback limit reached. Try again tomorrow.',
    );
  }
  return { feedbackDate: today, feedbackCount: sentToday + 1 };
};

/**
 * Saves the feedback, then sends a copy by email. The saved document is the
 * record, so a failed email is only logged and the user sees no error.
 *
 * The email goes out before the response, because Cloud Run stops the CPU
 * after it.
 */
export const createFeedback = async (
  userId: string,
  body: Record<string, unknown>,
) => {
  const feedback = { userId, ...parseFeedback(body) };
  const today = utcDay(new Date());

  const feedbackId = await feedbackRepo.saveFeedback(feedback, (quota) =>
    countFeedback(quota, today, config.feedbackDailyLimit),
  );

  try {
    await sendFeedbackMail(feedbackId, feedback);
  } catch (error) {
    // The message and the address of the user must not go into the logs.
    // eslint-disable-next-line no-console
    console.error('[feedback] The email copy was not sent', {
      feedbackId,
      code: (error as { code?: unknown }).code,
      responseCode: (error as { responseCode?: unknown }).responseCode,
    });
  }

  return { feedbackId };
};
