import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TestFactory } from '@/test/factories.js';
import {
  BadRequestError,
  TooManyRequestsError,
} from '@/utils/errors/ApiErrors.js';
import type { Feedback, FeedbackQuota } from '../types.js';

const mockSaveFeedback = vi.hoisted(() =>
  vi.fn<
    (
      feedback: Feedback,
      updateQuota: (quota: FeedbackQuota) => FeedbackQuota,
    ) => Promise<string>
  >(),
);
const mockSendFeedbackMail = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<void>>(),
);

vi.mock('../feedback.repository.js', () => ({
  saveFeedback: mockSaveFeedback,
}));
vi.mock('./feedback-mail.service.js', () => ({
  sendFeedbackMail: mockSendFeedbackMail,
}));

import { countFeedback, createFeedback } from './feedback.service.js';

const TODAY = '2026-12-27';
const { userId: USER_ID, ...BODY } = TestFactory.feedback();

beforeEach(() => {
  vi.resetAllMocks();
  mockSaveFeedback.mockResolvedValue('feedback-1');
});

describe('countFeedback', () => {
  it('starts at 1 on a new day', () => {
    const quota = { feedbackDate: '2026-12-26', feedbackCount: 5 };

    expect(countFeedback(quota, TODAY, 5)).toEqual({
      feedbackDate: TODAY,
      feedbackCount: 1,
    });
  });

  it('accepts the last message of the day and refuses the next one', () => {
    const quota = { feedbackDate: TODAY, feedbackCount: 4 };

    const next = countFeedback(quota, TODAY, 5);

    expect(next.feedbackCount).toBe(5);
    expect(() => countFeedback(next, TODAY, 5)).toThrow(TooManyRequestsError);
  });
});

describe('createFeedback', () => {
  it('saves the feedback and sends the copy', async () => {
    await expect(createFeedback(USER_ID, BODY)).resolves.toEqual({
      feedbackId: 'feedback-1',
    });

    const feedback = { userId: USER_ID, ...BODY };
    expect(mockSaveFeedback).toHaveBeenCalledExactlyOnceWith(
      feedback,
      expect.any(Function),
    );
    expect(mockSendFeedbackMail).toHaveBeenCalledExactlyOnceWith(
      'feedback-1',
      feedback,
    );
  });

  it('succeeds when the copy fails, and logs no user data', async () => {
    const log = vi.spyOn(console, 'error').mockReturnValue(undefined);
    mockSendFeedbackMail.mockRejectedValue(
      Object.assign(new Error(`Refused: ${BODY.message} ${BODY.email}`), {
        code: 'EAUTH',
        responseCode: 535,
      }),
    );

    await expect(createFeedback(USER_ID, BODY)).resolves.toEqual({
      feedbackId: 'feedback-1',
    });

    expect(log).toHaveBeenCalledOnce();
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain('EAUTH');
    expect(logged).not.toContain(BODY.message);
    expect(logged).not.toContain(BODY.email);
    log.mockRestore();
  });

  it('sends no copy when the feedback is not saved', async () => {
    mockSaveFeedback.mockRejectedValue(new TooManyRequestsError('limit'));

    await expect(createFeedback(USER_ID, BODY)).rejects.toThrow(
      TooManyRequestsError,
    );

    expect(mockSendFeedbackMail).not.toHaveBeenCalled();
  });

  it('saves nothing when the request is wrong', async () => {
    await expect(
      createFeedback(USER_ID, { ...BODY, message: '' }),
    ).rejects.toThrow(BadRequestError);

    expect(mockSaveFeedback).not.toHaveBeenCalled();
  });
});
