import { Router } from 'express';
import * as purchasesController from './purchases.controller.js';
import { verifyAuthTokenHandler } from '@/middlewares/verifyAuthToken.middleware.js';
import { verifyRevenueCatWebhookHandler } from '@/middlewares/verifyRevenueCatWebhook.middleware.js';

export const purchasesRouter = Router();
purchasesRouter.post(
  '/sync',
  verifyAuthTokenHandler,
  purchasesController.syncPurchase,
);

export const webhooksRouter = Router();
webhooksRouter.post(
  '/revenuecat',
  verifyRevenueCatWebhookHandler,
  purchasesController.handleRevenueCatWebhook,
);
