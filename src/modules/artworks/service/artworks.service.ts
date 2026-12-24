import config from '@/config/config.js';
import * as avatarRepo from '@/modules/avatars/avatars.repository.js';
import { isDocumentId, parseReport } from '@/modules/avatars/avatars.utils.js';
import { validatePrompt } from '@/modules/avatars/prompt-policy.js';
import {
  BadRequestError,
  NotFoundError,
  ServiceUnavailableError,
} from '@/utils/errors/ApiErrors.js';
import * as artworksRepo from '../artworks.repository.js';
import {
  ARTWORK_PROMPT_MAX_LENGTH,
  ARTWORK_STYLES,
  parseArtworkStyle,
} from '../artworks.utils.js';
import type { Artwork } from '../types.js';
import { startArtworkJob } from './artwork-queue.service.js';
import {
  failArtwork,
  orderArtwork,
  settleArtwork,
} from './artwork-state.service.js';

/** What the app shows on the create screen, so a new price needs no update. */
export const getSettings = () => ({
  isCreateAvailable: config.artworkJobs !== 'off',
  price: config.artworkPrice,
  promptMaxLength: ARTWORK_PROMPT_MAX_LENGTH,
  styles: Object.keys(ARTWORK_STYLES),
});

/** The part of an artwork that the app gets. */
const toView = ({
  id,
  status,
  prompt,
  style,
  avatarId,
  price,
  failure,
  media,
  aiGenerated,
  createdAt,
}: Artwork) => ({
  id,
  status,
  prompt,
  style,
  avatarId,
  price,
  failure,
  aiGenerated,
  createdAt,
  media: media && {
    previewUrl: media.preview.url,
    posterUrl: media.poster.url,
    pieces: media.pieces.map(({ id, url, bytes, width, height }) => ({
      id,
      url,
      bytes,
      width,
      height,
    })),
  },
});

const parseAvatarId = async (userId: string, value: unknown) => {
  if (value === undefined || value === null || value === '') return null;
  if (!isDocumentId(value)) throw new BadRequestError('avatarId is invalid');
  if (!(await avatarRepo.getAvatarById(value, userId))) {
    throw new NotFoundError(`avatar not found with id: ${value}`);
  }
  return value;
};

/**
 * Starts a new artwork and answers before it is made. The description is
 * checked before credits are taken, so a blocked one costs nothing.
 */
export const createArtwork = async (
  userId: string,
  input: { prompt?: unknown; style?: unknown; avatarId?: unknown },
) => {
  if (config.artworkJobs === 'off') {
    throw new ServiceUnavailableError('New artworks are not available yet.');
  }
  const { artwork, remainingCredits } = await orderArtwork(userId, {
    prompt: validatePrompt(input.prompt, ARTWORK_PROMPT_MAX_LENGTH),
    style: parseArtworkStyle(input.style),
    avatarId: await parseAvatarId(userId, input.avatarId),
  });

  const job = { userId, artworkId: artwork.id };
  try {
    await startArtworkJob(job);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[artworks] could not start a job', {
      ...job,
      error: String(error),
    });
    await failArtwork(job, 'unavailable');
    throw new ServiceUnavailableError(
      'Artwork generation is temporarily unavailable. Please try again.',
    );
  }
  return { artwork: toView(artwork), remainingCredits };
};

export const getArtworks = async (userId: string) => {
  const artworks = await artworksRepo.listArtworks(userId);
  const settled = await Promise.all(
    artworks.map((artwork) => settleArtwork(userId, artwork)),
  );
  return settled.map(toView);
};

const findArtwork = async (userId: string, artworkId: unknown) => {
  if (!isDocumentId(artworkId)) {
    throw new BadRequestError('artworkId is invalid');
  }
  const artwork = await artworksRepo.getArtwork(userId, artworkId);
  if (!artwork) {
    throw new NotFoundError(`artwork not found with id: ${artworkId}`);
  }
  return artwork;
};

export const getArtwork = async (userId: string, artworkId: unknown) =>
  toView(await settleArtwork(userId, await findArtwork(userId, artworkId)));

/**
 * Files a report about one of the user's artworks. A copy of the first frame
 * is kept under `reports/`, as for avatars.
 */
export const reportArtwork = async (
  userId: string,
  artworkId: unknown,
  reason: unknown,
  note: unknown,
) => {
  const report = parseReport(reason, note);
  const artwork = await findArtwork(userId, artworkId);
  if (!artwork.media) {
    throw new BadRequestError('Only an artwork that is ready can be reported');
  }

  const reportId = avatarRepo.newReportId();
  let imagePath: string | null = `reports/${reportId}.jpg`;
  try {
    await avatarRepo.copyFile(artwork.media.poster.path, imagePath);
  } catch {
    imagePath = null;
  }

  await artworksRepo.saveArtworkReport(reportId, {
    userId,
    artworkId: artwork.id,
    ...report,
    prompt: artwork.prompt,
    imagePath,
  });
  return { reportId };
};
