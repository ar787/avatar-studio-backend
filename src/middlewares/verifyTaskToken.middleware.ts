import type { NextFunction, Request, Response } from 'express';
import { OAuth2Client } from 'google-auth-library';

import config from '@/config/config.js';
import { UnauthorizedError } from '@/utils/errors/ApiErrors.js';

const client = new OAuth2Client();

/**
 * Accepts a call only from Cloud Tasks: Google signed its token for this
 * URL and for ARTWORK_TASKS_SERVICE_ACCOUNT. Anyone can get a Google token
 * for this URL with their own account, so the account is checked too.
 * Without these settings every call is refused.
 */
export const verifyTaskTokenHandler = async (
  req: Request,
  _: Response,
  next: NextFunction,
) => {
  const { artworkTasksUrl, artworkTasksServiceAccount } = config;
  const idToken = /^Bearer (\S+)$/.exec(req.header('Authorization') ?? '')?.[1];
  if (!artworkTasksUrl || !artworkTasksServiceAccount || !idToken) {
    next(new UnauthorizedError('Invalid task token'));
    return;
  }

  try {
    const ticket = await client.verifyIdToken({
      idToken,
      audience: artworkTasksUrl,
    });
    const payload = ticket.getPayload();
    if (
      payload?.email_verified !== true ||
      payload.email !== artworkTasksServiceAccount
    ) {
      throw new Error('The token is from another account');
    }
  } catch {
    next(new UnauthorizedError('Invalid task token'));
    return;
  }

  next();
};
