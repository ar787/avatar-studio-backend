import config from '@/config/config.js';
import {
  returnGenerationCredit,
  takeGenerationCredit,
  utcDay,
} from '@/modules/users/service/user.service.js';
import type { ArtworkStyle } from '../artworks.utils.js';
import * as artworksRepo from '../artworks.repository.js';
import type {
  Artwork,
  ArtworkFailure,
  ArtworkJob,
  ArtworkMedia,
} from '../types.js';

/**
 * An artwork takes about one minute. After this time without a change, its
 * job is gone, for example because the container stopped.
 */
export const STALE_AFTER_MS = 15 * 60_000;

const isActive = ({ status }: Artwork) =>
  status === 'queued' || status === 'making';

export const isStale = (artwork: Artwork, now: Date) =>
  isActive(artwork) &&
  now.getTime() - artwork.updatedAt.getTime() > STALE_AFTER_MS;

/** Takes the credits and creates the artwork, both or none. */
export const orderArtwork = async (
  userId: string,
  request: { prompt: string; style: ArtworkStyle; avatarId: string | null },
) => {
  const now = new Date();
  const today = utcDay(now);
  const artwork: Artwork = {
    ...request,
    id: artworksRepo.newArtworkId(userId),
    status: 'queued',
    price: config.artworkPrice,
    reservedOn: today,
    failure: null,
    media: null,
    aiGenerated: true,
    generators: {
      picture: config.geminiImageModel,
      video: config.geminiVideoModel,
    },
    reported: false,
    createdAt: now,
    updatedAt: now,
  };

  const { quota } = await artworksRepo.changeArtwork(
    userId,
    artwork.id,
    ({ quota }) => ({
      artwork,
      quota: takeGenerationCredit(
        quota,
        today,
        config.dailyGenerationLimit,
        artwork.price,
      ),
    }),
  );
  return { artwork, remainingCredits: quota.credits };
};

/**
 * Marks a queued artwork as being made. Returns undefined when there is
 * nothing to do. Cloud Tasks can deliver a job two times, and only the first
 * one may spend money.
 */
export const startArtwork = async ({ userId, artworkId }: ArtworkJob) => {
  const { artwork, changed } = await artworksRepo.changeArtwork(
    userId,
    artworkId,
    ({ artwork }) =>
      artwork?.status === 'queued'
        ? { artwork: { ...artwork, status: 'making', updatedAt: new Date() } }
        : undefined,
  );
  return changed ? artwork : undefined;
};

export const finishArtwork = (
  { userId, artworkId }: ArtworkJob,
  media: ArtworkMedia,
) =>
  artworksRepo.changeArtwork(userId, artworkId, ({ artwork }) =>
    artwork?.status === 'making'
      ? {
          artwork: {
            ...artwork,
            status: 'ready',
            media,
            updatedAt: new Date(),
          },
        }
      : undefined,
  );

/**
 * Marks an artwork as failed and gives the credits back, both or none. An
 * artwork that is ready or failed stays as it is, so there is one refund at
 * most. A blocked artwork still uses the daily slot, as avatars do.
 */
export const failArtwork = async (
  { userId, artworkId }: ArtworkJob,
  failure: ArtworkFailure,
  isAllowed: (artwork: Artwork) => boolean = isActive,
) => {
  const { artwork } = await artworksRepo.changeArtwork(
    userId,
    artworkId,
    ({ artwork, quota }) =>
      artwork && isAllowed(artwork)
        ? {
            artwork: {
              ...artwork,
              status: 'failed',
              failure,
              updatedAt: new Date(),
            },
            quota: returnGenerationCredit(
              quota,
              artwork.reservedOn,
              failure !== 'blocked',
              artwork.price,
            ),
          }
        : undefined,
  );
  return artwork;
};

/** Fails an artwork whose job is gone. Returns the artwork as it is then. */
export const settleArtwork = async (userId: string, artwork: Artwork) => {
  if (!isStale(artwork, new Date())) return artwork;
  const settled = await failArtwork(
    { userId, artworkId: artwork.id },
    'unavailable',
    (current) => isStale(current, new Date()),
  );
  return settled ?? artwork;
};
