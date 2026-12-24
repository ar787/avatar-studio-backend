import { v4 as uuidv4 } from 'uuid';
import { FieldValue } from 'firebase-admin/firestore';
import { bucket, db } from '@/config/firebase.js';
import config from '@/config/config.js';
import { getPermanentUrl } from '@/modules/avatars/avatars.repository.js';
import {
  getGenerationQuota,
  setGenerationQuota,
  type GenerationQuota,
} from '@/modules/users/user.repository.js';
import { artworkConverter } from './converter.js';
import type {
  Artwork,
  ArtworkJob,
  ArtworkReport,
  StoredFile,
} from './types.js';

const artworksOf = (userId: string) =>
  db
    .collection('users')
    .doc(userId)
    .collection('artworks')
    .withConverter(artworkConverter);

export const newArtworkId = (userId: string) => artworksOf(userId).doc().id;

export const getArtwork = async (userId: string, artworkId: string) =>
  (await artworksOf(userId).doc(artworkId).get()).data();

/** The user's artworks, newest first. */
export const listArtworks = async (userId: string) => {
  const snapshot = await artworksOf(userId).orderBy('createdAt', 'desc').get();
  return snapshot.docs.map((doc) => doc.data());
};

export type ArtworkState = {
  artwork: Artwork | undefined;
  quota: GenerationQuota;
};

/** What to save. Leave out a part, or return undefined, to keep it as it is. */
export type ArtworkChange = { artwork?: Artwork; quota?: GenerationQuota };

/**
 * Changes an artwork and the user's credits in one transaction, so credits
 * are taken and given back exactly once. Errors thrown by `change` abort it.
 * Returns the state after the change, and whether something changed.
 */
export const changeArtwork = (
  userId: string,
  artworkId: string,
  change: (state: ArtworkState) => ArtworkChange | undefined,
): Promise<ArtworkState & { changed: boolean }> =>
  db.runTransaction(async (transaction) => {
    const ref = artworksOf(userId).doc(artworkId);
    const quota = await getGenerationQuota(transaction, userId);
    const artwork = (await transaction.get(ref)).data();

    const next = change({ artwork, quota });
    if (next?.artwork) transaction.set(ref, next.artwork);
    if (next?.quota) setGenerationQuota(transaction, userId, next.quota);

    return {
      artwork: next?.artwork ?? artwork,
      quota: next?.quota ?? quota,
      changed: next !== undefined,
    };
  });

const folderOf = ({ userId, artworkId }: ArtworkJob) =>
  `users/${userId}/artworks/${artworkId}/`;

/** Saves a file of an artwork and returns its permanent download link. */
export const saveArtworkFile = async (
  job: ArtworkJob,
  name: string,
  content: Buffer,
  contentType: string,
  generator: string,
): Promise<StoredFile> => {
  const path = `${folderOf(job)}${name}`;
  const downloadToken = uuidv4();

  await bucket.file(path).save(content, {
    resumable: false,
    contentType,
    metadata: {
      contentType,
      contentDisposition: 'inline',
      // The files of an artwork never change.
      cacheControl: 'private, max-age=31536000, immutable',
      metadata: {
        firebaseStorageDownloadTokens: downloadToken,
        aiGenerated: 'true',
        generator,
      },
    },
  });

  return {
    path,
    url: getPermanentUrl(
      config.firebaseStorageBucket,
      encodeURIComponent(path),
      downloadToken,
    ),
    bytes: content.length,
  };
};

export const deleteArtworkFiles = async (job: ArtworkJob): Promise<void> => {
  await bucket.deleteFiles({ prefix: folderOf(job), force: true });
};

export const readFile = async (path: string): Promise<Buffer> => {
  const [content] = await bucket.file(path).download();
  return content;
};

/** Saves a report and marks the artwork as reported, in one batch. */
export const saveArtworkReport = async (
  reportId: string,
  report: ArtworkReport,
): Promise<void> => {
  const batch = db.batch();
  batch.set(db.collection('reports').doc(reportId), {
    ...report,
    status: 'open',
    createdAt: FieldValue.serverTimestamp(),
  });
  batch.update(artworksOf(report.userId).doc(report.artworkId), {
    reported: true,
  });
  await batch.commit();
};
