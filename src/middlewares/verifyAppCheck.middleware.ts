import type { NextFunction, Request, Response } from 'express';
import { getAppCheck } from 'firebase-admin/app-check';

import config from '@/config/config.js';
import { UnauthorizedError } from '@/utils/errors/ApiErrors.js';

export const APP_CHECK_HEADER = 'X-Firebase-AppCheck';

/**
 * Verifies the Firebase App Check token sent by the iOS app (App Attest) or
 * the web app (reCAPTCHA Enterprise), so only real installs can spend
 * generation credits.
 *
 * APP_CHECK_MODE controls what happens without a valid token:
 * - `enforce`: the request is refused with 401.
 * - `monitor` (default): the request goes through and a warning is logged,
 *   so clients can start sending tokens before enforcement is turned on.
 * - `off`: tokens are not checked.
 */
export const verifyAppCheckHandler = async (
  req: Request,
  _: Response,
  next: NextFunction,
) => {
  if (config.appCheckMode === 'off') {
    next();
    return;
  }

  const token = req.header(APP_CHECK_HEADER);
  let problem: string | undefined;

  if (!token) {
    problem = 'Missing App Check token';
  } else {
    try {
      await getAppCheck().verifyToken(token);
    } catch {
      problem = 'Invalid App Check token';
    }
  }

  if (!problem) {
    next();
    return;
  }

  if (config.appCheckMode === 'enforce') {
    next(new UnauthorizedError(problem));
    return;
  }

  // eslint-disable-next-line no-console
  console.warn(`[app-check] ${problem} on ${req.method} ${req.originalUrl}`);
  next();
};
