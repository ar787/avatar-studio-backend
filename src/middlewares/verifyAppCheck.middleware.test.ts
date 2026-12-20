import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { NextFunction, Request, Response } from 'express';

const mockConfig = vi.hoisted(() => ({ appCheckMode: 'monitor' }));
const mockVerifyToken = vi.hoisted(() =>
  vi.fn<(token: string) => Promise<unknown>>(),
);

vi.mock('@/config/config.js', () => ({ default: mockConfig }));
vi.mock('firebase-admin/app-check', () => ({
  getAppCheck: () => ({ verifyToken: mockVerifyToken }),
}));

import { verifyAppCheckHandler } from './verifyAppCheck.middleware.js';
import { UnauthorizedError } from '@/utils/errors/ApiErrors.js';

const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

const requestWith = (token?: string) =>
  ({
    method: 'POST',
    originalUrl: '/api/v1/avatars',
    header: (name: string) =>
      name === 'X-Firebase-AppCheck' ? token : undefined,
  }) as unknown as Request;

const run = async (token?: string) => {
  const next = vi.fn();
  await verifyAppCheckHandler(
    requestWith(token),
    {} as Response,
    next as unknown as NextFunction,
  );
  return next;
};

describe('verifyAppCheckHandler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    warn.mockClear();
    mockVerifyToken.mockResolvedValue({ appId: 'ios-app' });
  });

  describe.each(['monitor', 'enforce'])('in %s mode', (mode) => {
    beforeEach(() => {
      mockConfig.appCheckMode = mode;
    });

    it('lets a request with a valid token through', async () => {
      const next = await run('valid-token');

      expect(mockVerifyToken).toHaveBeenCalledWith('valid-token');
      expect(next).toHaveBeenCalledWith();
    });
  });

  describe('in enforce mode', () => {
    beforeEach(() => {
      mockConfig.appCheckMode = 'enforce';
    });

    it('refuses a request without a token', async () => {
      const next = await run();

      expect(next).toHaveBeenCalledWith(expect.any(UnauthorizedError));
    });

    it('refuses a request with an invalid token', async () => {
      mockVerifyToken.mockRejectedValue(new Error('bad token'));

      const next = await run('forged');

      expect(next).toHaveBeenCalledWith(expect.any(UnauthorizedError));
    });
  });

  describe('in monitor mode', () => {
    beforeEach(() => {
      mockConfig.appCheckMode = 'monitor';
    });

    it('lets requests without a valid token through and logs them', async () => {
      mockVerifyToken.mockRejectedValue(new Error('bad token'));

      const missing = await run();
      const invalid = await run('forged');

      expect(missing).toHaveBeenCalledWith();
      expect(invalid).toHaveBeenCalledWith();
      expect(warn).toHaveBeenCalledTimes(2);
    });
  });

  it('skips verification when off', async () => {
    mockConfig.appCheckMode = 'off';

    const next = await run();

    expect(mockVerifyToken).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith();
  });
});
