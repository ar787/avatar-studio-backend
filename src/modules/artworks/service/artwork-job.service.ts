import {
  generateImage,
  type GeneratedImage,
} from '@/modules/avatars/providers/gemini.provider.js';
import * as avatarRepo from '@/modules/avatars/avatars.repository.js';
import {
  ContentPolicyError,
  NotFoundError,
  ServiceUnavailableError,
} from '@/utils/errors/ApiErrors.js';
import * as artworksRepo from '../artworks.repository.js';
import {
  buildLoopPrompt,
  buildPicturePrompt,
  STEAM_FILE_NAMES,
  STEAM_PIECES,
  type SteamPieceId,
} from '../artworks.utils.js';
import { makeArtworkFiles } from '../media/artwork-files.js';
import { generateLoop } from '../providers/omni.provider.js';
import type {
  Artwork,
  ArtworkFailure,
  ArtworkJob,
  ArtworkMedia,
  SteamPiece,
} from '../types.js';
import {
  failArtwork,
  finishArtwork,
  startArtwork,
} from './artwork-state.service.js';

const MIME_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
} as const;

const readCharacter = async (
  userId: string,
  avatarId: string,
): Promise<GeneratedImage> => {
  const avatar = await avatarRepo.getAvatarById(avatarId, userId);
  if (!avatar) throw new Error('The avatar of the artwork does not exist');
  return {
    bytes: await artworksRepo.readFile(avatar.storagePath),
    mimeType: MIME_TYPES[avatar.extension],
  };
};

const makePicture = async (userId: string, artwork: Artwork) => {
  const reference =
    artwork.avatarId === null
      ? undefined
      : await readCharacter(userId, artwork.avatarId);
  const images = await generateImage(
    buildPicturePrompt(artwork.prompt, artwork.style, reference !== undefined),
    { aspectRatio: '9:16', ...(reference && { reference }) },
  );
  const picture = images.at(-1);
  if (!picture) throw new Error('The model returned no picture');
  return picture;
};

const makeMedia = async (
  job: ArtworkJob,
  artwork: Artwork,
): Promise<ArtworkMedia> => {
  const { picture: pictureModel, video: videoModel } = artwork.generators;
  const saveVideoFile = (name: string, content: Buffer, contentType: string) =>
    artworksRepo.saveArtworkFile(job, name, content, contentType, videoModel);

  const picture = await makePicture(job.userId, artwork);
  const video = await generateLoop(picture, buildLoopPrompt(artwork.prompt));
  const files = await makeArtworkFiles(video);

  const savePiece = async (id: SteamPieceId): Promise<SteamPiece> => ({
    id,
    width: STEAM_PIECES[id].width,
    height: STEAM_PIECES[id].canvas.height,
    ...(await saveVideoFile(
      STEAM_FILE_NAMES[id],
      files.pieces[id],
      'image/gif',
    )),
  });

  const saves = [
    artworksRepo.saveArtworkFile(
      job,
      picture.mimeType === 'image/jpeg' ? 'picture.jpg' : 'picture.png',
      picture.bytes,
      picture.mimeType,
      pictureModel,
    ),
    saveVideoFile('source.mp4', video, 'video/mp4'),
    saveVideoFile('preview.mp4', files.preview, 'video/mp4'),
    saveVideoFile('poster.jpg', files.poster, 'image/jpeg'),
    savePiece('main'),
    savePiece('side'),
    savePiece('featured'),
  ] as const;
  // When one save fails, wait for the others too. Then no file is saved after
  // the files of the failed artwork are deleted.
  await Promise.allSettled(saves);
  const [savedPicture, source, preview, poster, ...pieces] =
    await Promise.all(saves);

  return { picture: savedPicture, source, preview, poster, pieces };
};

const failureOf = (error: unknown): ArtworkFailure => {
  if (error instanceof ContentPolicyError) return 'blocked';
  if (error instanceof ServiceUnavailableError) return 'unavailable';
  return 'error';
};

/** Makes the artwork and saves the result. Returns false when it failed. */
const makeArtwork = async (
  job: ArtworkJob,
  artwork: Artwork,
): Promise<boolean> => {
  let media: ArtworkMedia;
  try {
    media = await makeMedia(job, artwork);
  } catch (error) {
    const failure = failureOf(error);
    // eslint-disable-next-line no-console
    console.error('[artworks] could not make an artwork', {
      ...job,
      failure,
      error: String(error),
    });
    await failArtwork(job, failure);
    return false;
  }
  return (await finishArtwork(job, media)).changed;
};

/**
 * Makes a queued artwork: the picture, then the loop, then the files. When a
 * step fails, the user gets the credits back and can try again. Nothing is
 * tried again here, because each try costs money.
 */
export const runArtworkJob = async (job: ArtworkJob): Promise<void> => {
  try {
    const artwork = await startArtwork(job);
    if (!artwork) return;
    if (await makeArtwork(job, artwork)) return;
  } catch (error) {
    // The account was deleted while the artwork was in the queue or was made.
    if (!(error instanceof NotFoundError)) throw error;
  }
  // No artwork uses these files, so do not keep them.
  await artworksRepo.deleteArtworkFiles(job);
};
