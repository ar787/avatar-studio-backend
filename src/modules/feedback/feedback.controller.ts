import type { NextFunction, Request, Response } from 'express';

import { UnauthorizedError } from '@/utils/errors/ApiErrors.js';
import { HttpStatusCode } from '@/utils/httpStatusCodes.js';
import * as feedbackService from './service/feedback.service.js';

export const createFeedback = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const userId = req.user?.uid;
    if (!userId) {
      throw new UnauthorizedError('User not authorized');
    }
    const data = await feedbackService.createFeedback(userId, req.body ?? {});
    res.status(HttpStatusCode.CREATED).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};
