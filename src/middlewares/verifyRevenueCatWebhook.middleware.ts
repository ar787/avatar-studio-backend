import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

import config from '@/config/config.js';
import { UnauthorizedError } from '@/utils/errors/ApiErrors.js';

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * Accepts a webhook only when its Authorization header equals
 * REVENUECAT_WEBHOOK_AUTH, the value set for the webhook in RevenueCat.
 * Without that setting every webhook is refused.
 */
export const verifyRevenueCatWebhookHandler = (
  req: Request,
  _: Response,
  next: NextFunction,
) => {
  const expected = config.revenueCatWebhookAuth;
  const received = req.header('Authorization') ?? '';

  if (!expected || !timingSafeEqual(digest(received), digest(expected))) {
    next(new UnauthorizedError('Invalid webhook authorization'));
    return;
  }

  next();
};
