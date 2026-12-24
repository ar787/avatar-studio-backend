import type { ArtworkStyle, SteamPieceId } from './artworks.utils.js';

export type ArtworkStatus = 'queued' | 'making' | 'ready' | 'failed';

/**
 * Why an artwork failed:
 * - `blocked`: the safety filter refused the description or the picture.
 * - `unavailable`: Google did not answer, or the job never finished.
 * - `error`: anything else, such as a file that could not be made.
 */
export type ArtworkFailure = 'blocked' | 'unavailable' | 'error';

/** A file in Cloud Storage with a permanent download link. */
export type StoredFile = {
  path: string;
  url: string;
  bytes: number;
};

export type SteamPiece = StoredFile & {
  id: SteamPieceId;
  width: number;
  height: number;
};

export type ArtworkMedia = {
  /** The still picture that the video starts from. */
  picture: StoredFile;
  /** The video as the model made it, kept so files can be made again. */
  source: StoredFile;
  /** The loop that the app plays: 630 x 946, H.264, no sound. */
  preview: StoredFile;
  /** The first frame of the loop. */
  poster: StoredFile;
  pieces: SteamPiece[];
};

/** A document in `users/{uid}/artworks`. */
export type Artwork = {
  id: string;
  status: ArtworkStatus;
  prompt: string;
  style: ArtworkStyle;
  /** The user's avatar that the artwork shows, if one was picked. */
  avatarId: string | null;
  /** Credits paid. They are given back when the artwork fails. */
  price: number;
  /** The UTC day whose daily slot the artwork uses, as YYYY-MM-DD. */
  reservedOn: string;
  failure: ArtworkFailure | null;
  media: ArtworkMedia | null;
  /** Marks content made by an AI model (EU AI Act Art. 50). */
  aiGenerated: true;
  generators: { picture: string; video: string };
  reported: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type ArtworkJob = { userId: string; artworkId: string };

export type ArtworkReport = {
  userId: string;
  artworkId: string;
  reason: string;
  note: string;
  prompt: string;
  /** Copy of the first frame under `reports/`. */
  imagePath: string | null;
};
