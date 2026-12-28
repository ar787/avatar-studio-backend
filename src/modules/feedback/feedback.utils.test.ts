import { describe, expect, it } from 'vitest';

import { BadRequestError } from '@/utils/errors/ApiErrors.js';
import { FEEDBACK_MAX_LENGTH, parseFeedback } from './feedback.utils.js';

const BODY = {
  topic: 'idea',
  message: 'Add a dark frame.',
  email: 'name@example.com',
  appVersion: '1.0',
  build: '7',
  systemVersion: '26.1',
  deviceModel: 'iPhone16,1',
};

describe('parseFeedback', () => {
  it('returns the feedback', () => {
    expect(parseFeedback(BODY)).toEqual(BODY);
  });

  it('removes spaces around the message and the address', () => {
    const feedback = parseFeedback({
      ...BODY,
      message: '\n Add a dark frame. ',
      email: ' name@example.com ',
    });

    expect(feedback.message).toBe('Add a dark frame.');
    expect(feedback.email).toBe('name@example.com');
  });

  it.each([undefined, null, '', '  '])(
    'accepts feedback without an address: %j',
    (email) => {
      expect(parseFeedback({ ...BODY, email }).email).toBeNull();
    },
  );

  it.each([
    'name',
    'name@example',
    '@example.com',
    'na me@example.com',
    'a@example.com, b@example.com',
    'name@example.com\r\nBcc: other@example.com',
    'Name <name@example.com>',
    `${'a'.repeat(250)}@example.com`,
    42,
  ])('refuses the address %j', (email) => {
    expect(() => parseFeedback({ ...BODY, email })).toThrow(BadRequestError);
  });

  it.each([undefined, null, 42, '', ' \n '])(
    'refuses the message %j',
    (message) => {
      expect(() => parseFeedback({ ...BODY, message })).toThrow(
        BadRequestError,
      );
    },
  );

  it('counts an emoji as one character', () => {
    const longest = '👨‍👩‍👧‍👦'.repeat(FEEDBACK_MAX_LENGTH);

    expect(parseFeedback({ ...BODY, message: longest }).message).toBe(longest);
    expect(() => parseFeedback({ ...BODY, message: `${longest}.` })).toThrow(
      BadRequestError,
    );
  });

  it.each([undefined, null, 'praise', 1])('refuses the topic %j', (topic) => {
    expect(() => parseFeedback({ ...BODY, topic })).toThrow(BadRequestError);
  });

  it('keeps the message when the app details are wrong', () => {
    const feedback = parseFeedback({
      topic: 'other',
      message: 'Hello',
      appVersion: 1,
      systemVersion: '26.1\nUser ID: other',
      deviceModel: 'x'.repeat(100),
    });

    expect(feedback).toMatchObject({
      message: 'Hello',
      appVersion: '',
      build: '',
      systemVersion: '26.1 User ID: other',
      deviceModel: 'x'.repeat(40),
    });
  });
});
