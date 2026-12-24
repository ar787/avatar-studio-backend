import { Router } from 'express';

import { verifyAppCheckHandler } from '@/middlewares/verifyAppCheck.middleware.js';
import { verifyAuthTokenHandler } from '@/middlewares/verifyAuthToken.middleware.js';
import { verifyTaskTokenHandler } from '@/middlewares/verifyTaskToken.middleware.js';
import * as artworksController from './artworks.controller.js';

export const artworksRouter = Router();
artworksRouter.get('/settings', artworksController.getSettings);

artworksRouter.use(verifyAuthTokenHandler);
artworksRouter.post(
  '/',
  verifyAppCheckHandler,
  artworksController.createArtwork,
);
artworksRouter.get('/library', artworksController.getArtworks);
artworksRouter.get('/library/:artworkId', artworksController.getArtwork);
artworksRouter.post(
  '/library/:artworkId/report',
  artworksController.reportArtwork,
);

export const artworkJobsRouter = Router();
artworkJobsRouter.post(
  '/run',
  verifyTaskTokenHandler,
  artworksController.runJob,
);
