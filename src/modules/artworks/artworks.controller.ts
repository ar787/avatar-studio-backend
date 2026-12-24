import type { NextFunction, Request, Response } from 'express';

import { isDocumentId } from '@/modules/avatars/avatars.utils.js';
import {
  BadRequestError,
  UnauthorizedError,
} from '@/utils/errors/ApiErrors.js';
import { HttpStatusCode } from '@/utils/httpStatusCodes.js';
import { runArtworkJob } from './service/artwork-job.service.js';
import * as artworksService from './service/artworks.service.js';

const requireUserId = (req: Request) => {
  if (!req.user) throw new UnauthorizedError('User not authorized');
  return req.user.uid;
};

export const getSettings = (_: Request, res: Response) => {
  res
    .status(HttpStatusCode.OK)
    .json({ success: true, data: artworksService.getSettings() });
};

export const createArtwork = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const data = await artworksService.createArtwork(
      requireUserId(req),
      req.body ?? {},
    );
    res.status(HttpStatusCode.ACCEPTED).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const getArtworks = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const data = await artworksService.getArtworks(requireUserId(req));
    res.status(HttpStatusCode.OK).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const getArtwork = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const data = await artworksService.getArtwork(
      requireUserId(req),
      req.params.artworkId,
    );
    res.status(HttpStatusCode.OK).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const reportArtwork = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { reason, note } = req.body ?? {};
    const data = await artworksService.reportArtwork(
      requireUserId(req),
      req.params.artworkId,
      reason,
      note,
    );
    res.status(HttpStatusCode.CREATED).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

/** Called by Cloud Tasks. It answers when the artwork is ready or failed. */
export const runJob = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { userId, artworkId } = req.body?.data ?? {};
    if (!isDocumentId(userId) || !isDocumentId(artworkId)) {
      throw new BadRequestError('userId and artworkId are required');
    }
    await runArtworkJob({ userId, artworkId });
    res.status(HttpStatusCode.OK).json({ success: true });
  } catch (error) {
    next(error);
  }
};
