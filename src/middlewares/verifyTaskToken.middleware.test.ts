import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';

const URL = 'https://backend.example.com/api/v1/internal/artworks/run';
const ACCOUNT = 'tasks@demo-test.iam.gserviceaccount.com';

const mockConfig = vi.hoisted(() => ({
  artworkTasksUrl: '',
  artworkTasksServiceAccount: '',
}));
const mockVerifyIdToken = vi.hoisted(() => vi.fn());

vi.mock('@/config/config.js', () => ({ default: mockConfig }));
vi.mock('google-auth-library', () => ({
  OAuth2Client: class {
    verifyIdToken = mockVerifyIdToken;
  },
}));

import { UnauthorizedError } from '@/utils/errors/ApiErrors.js';
import { verifyTaskTokenHandler } from './verifyTaskToken.middleware.js';

const run = async (authorization?: string) => {
  const next = vi.fn();
  await verifyTaskTokenHandler(
    { header: () => authorization } as unknown as Request,
    {} as Response,
    next as unknown as NextFunction,
  );
  return next;
};

const tokenOf = (payload: unknown) =>
  mockVerifyIdToken.mockResolvedValue({ getPayload: () => payload });

describe('verifyTaskTokenHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockConfig.artworkTasksUrl = URL;
    mockConfig.artworkTasksServiceAccount = ACCOUNT;
    tokenOf({ email: ACCOUNT, email_verified: true });
  });

  it('accepts a call that Cloud Tasks signed for this URL', async () => {
    const next = await run('Bearer token');

    expect(mockVerifyIdToken).toHaveBeenCalledWith({
      idToken: 'token',
      audience: URL,
    });
    expect(next).toHaveBeenCalledExactlyOnceWith();
  });

  it.each([
    ['another account', { email: 'me@example.com', email_verified: true }],
    ['an unverified email', { email: ACCOUNT, email_verified: false }],
    ['no email', { sub: '1' }],
    ['no payload', undefined],
  ])('refuses a token with %s', async (_, payload) => {
    tokenOf(payload);

    const next = await run('Bearer token');

    expect(next).toHaveBeenCalledExactlyOnceWith(expect.any(UnauthorizedError));
  });

  it('refuses a token that Google did not sign', async () => {
    mockVerifyIdToken.mockRejectedValue(new Error('Invalid token signature'));

    const next = await run('Bearer token');

    expect(next).toHaveBeenCalledExactlyOnceWith(expect.any(UnauthorizedError));
  });

  it.each([undefined, 'token', 'Bearer ', 'Basic dXNlcg=='])(
    'refuses the header %j',
    async (header) => {
      const next = await run(header);

      expect(next).toHaveBeenCalledWith(expect.any(UnauthorizedError));
      expect(mockVerifyIdToken).not.toHaveBeenCalled();
    },
  );

  it.each(['artworkTasksUrl', 'artworkTasksServiceAccount'] as const)(
    'refuses every call when %s is not set',
    async (setting) => {
      mockConfig[setting] = '';

      const next = await run('Bearer token');

      expect(next).toHaveBeenCalledWith(expect.any(UnauthorizedError));
      expect(mockVerifyIdToken).not.toHaveBeenCalled();
    },
  );
});
