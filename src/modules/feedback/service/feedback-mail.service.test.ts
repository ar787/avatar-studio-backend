import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TestFactory } from '@/test/factories.js';

const mockSendMail = vi.hoisted(() =>
  vi.fn<(mail: unknown) => Promise<unknown>>(),
);
const mockClose = vi.hoisted(() => vi.fn<() => void>());
const mockCreateTransport = vi.hoisted(() =>
  vi.fn<(options: unknown) => unknown>(),
);

vi.mock('nodemailer', () => ({
  default: { createTransport: mockCreateTransport },
}));

import config from '@/config/config.js';
import { feedbackMail, sendFeedbackMail } from './feedback-mail.service.js';

const FEEDBACK = TestFactory.feedback();
const MAILBOX = 'app@example.test';

beforeEach(() => {
  vi.resetAllMocks();
  mockCreateTransport.mockReturnValue({
    sendMail: mockSendMail,
    close: mockClose,
  });
  mockSendMail.mockResolvedValue({});
  config.feedbackMailUser = MAILBOX;
  config.feedbackMailPassword = 'app-password';
});

afterEach(() => {
  config.feedbackMailUser = '';
  config.feedbackMailPassword = '';
  vi.useRealTimers();
});

describe('feedbackMail', () => {
  it('goes from the app mailbox to itself, with all details', () => {
    const mail = feedbackMail('feedback-1', FEEDBACK);

    expect(mail).toMatchObject({
      from: { address: MAILBOX },
      to: MAILBOX,
      replyTo: 'name@example.com',
      subject: '[Problem] The saved picture is blurry.',
    });
    expect(mail.text).toBe(
      [
        'The saved picture is blurry.',
        '',
        '----',
        'Answer to: name@example.com',
        'App: 1.0 (7)',
        'iOS: 26.1',
        'Device: iPhone16,1',
        `User ID: ${FEEDBACK.userId}`,
        'Feedback ID: feedback-1',
      ].join('\n'),
    );
  });

  it('says so when the user gave no address', () => {
    const mail = feedbackMail('feedback-1', { ...FEEDBACK, email: null });

    expect(mail).not.toHaveProperty('replyTo');
    expect(mail.text).toContain('Answer to: the user gave no address');
  });

  it('puts the start of a long message on one line in the subject', () => {
    const message = `First line\r\nBcc: other@example.com\n${'a'.repeat(100)}`;

    const { subject } = feedbackMail('feedback-1', { ...FEEDBACK, message });

    expect(subject).toBe(
      `[Problem] First line Bcc: other@example.com ${'a'.repeat(26)}…`,
    );
  });
});

describe('sendFeedbackMail', () => {
  it('signs in to Gmail and sends the copy', async () => {
    await sendFeedbackMail('feedback-1', FEEDBACK);

    expect(mockCreateTransport).toHaveBeenCalledExactlyOnceWith({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user: MAILBOX, pass: 'app-password' },
    });
    expect(mockSendMail).toHaveBeenCalledExactlyOnceWith(
      feedbackMail('feedback-1', FEEDBACK),
    );
    expect(mockClose).toHaveBeenCalledOnce();
  });

  it.each(['feedbackMailUser', 'feedbackMailPassword'] as const)(
    'sends nothing without %s',
    async (setting) => {
      config[setting] = '';

      await sendFeedbackMail('feedback-1', FEEDBACK);

      expect(mockCreateTransport).not.toHaveBeenCalled();
    },
  );

  it('passes on an error from Gmail', async () => {
    mockSendMail.mockRejectedValue(new Error('refused'));

    await expect(sendFeedbackMail('feedback-1', FEEDBACK)).rejects.toThrow(
      'refused',
    );
    expect(mockClose).toHaveBeenCalledOnce();
  });

  it('stops after 5 seconds', async () => {
    vi.useFakeTimers();
    mockSendMail.mockReturnValue(new Promise(() => {}));

    const sending = expect(
      sendFeedbackMail('feedback-1', FEEDBACK),
    ).rejects.toMatchObject({ code: 'ETIMEDOUT' });
    await vi.advanceTimersByTimeAsync(5_000);

    await sending;
    expect(mockClose).toHaveBeenCalledOnce();
  });
});
