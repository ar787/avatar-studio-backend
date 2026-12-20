import { type NextFunction, type Request, type Response } from 'express';
import * as purchasesService from './service/purchases.service.js';
import {
  isValidTransactionId,
  parseRevenueCatEvent,
} from './purchases.utils.js';
import { HttpStatusCode } from '@/utils/httpStatusCodes.js';
import {
  BadRequestError,
  UnauthorizedError,
} from '@/utils/errors/ApiErrors.js';

export const syncPurchase = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const userId = req.user?.uid;
    if (!userId) {
      throw new UnauthorizedError('User not authorized');
    }

    const transactionId: unknown = req.body?.transactionId;
    if (!isValidTransactionId(transactionId)) {
      throw new BadRequestError('A valid transactionId is required.');
    }

    const result = await purchasesService.syncPurchase(userId, transactionId);
    res.status(HttpStatusCode.OK).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

export const handleRevenueCatWebhook = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const event = parseRevenueCatEvent(req.body);
    if (!event) {
      throw new BadRequestError('The body has no RevenueCat event.');
    }

    await purchasesService.handleRevenueCatEvent(event);
    res.status(HttpStatusCode.OK).json({ success: true });
  } catch (error) {
    next(error);
  }
};
