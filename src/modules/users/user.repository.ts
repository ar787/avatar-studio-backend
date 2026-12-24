import admin from 'firebase-admin';
import { bucket, db, firestore } from '@/config/firebase.js';
import { NotFoundError } from '@/utils/errors/ApiErrors.js';
import { userProfileConverter } from './converter.js';
import type { UserProfile } from './types.js';

export const getUserProfileData = async (userId: string) => {
  return await db
    .collection('users')
    .doc(userId)
    .withConverter(userProfileConverter)
    .get();
};

export const updateUserProfile = async (
  userId: string,
  userProfile: Partial<UserProfile>,
) => {
  const userRef = db
    .collection('users')
    .doc(userId)
    .withConverter(userProfileConverter);

  return await userRef.update({
    ...userProfile,
  });
};

export const uploadImage = async (
  storagePath: string,
  file: Express.Multer.File,
  downloadToken: string,
) => {
  const fileUpload = bucket.file(storagePath);

  await fileUpload.save(file.buffer, {
    metadata: {
      contentType: file.mimetype,
      metadata: {
        firebaseStorageDownloadTokens: downloadToken,
      },
    },
  });
};

export const checkIsDocExists = (doc: FirebaseFirestore.DocumentSnapshot) => {
  return doc.exists;
};

export const getUserRef = (userId: string) => {
  return db.collection('users').doc(userId);
};

export const runUpdateCreditTransaction = (
  userId: string,
  updateFn: (currentCredits: number) => number,
) => {
  const userRef = getUserRef(userId);

  return db.runTransaction(async (transaction) => {
    const userDoc = await transaction.get(userRef);

    if (!userDoc.exists) {
      throw new NotFoundError('User profile not found.');
    }

    const currentCredits = userDoc.data()?.credits ?? 0;
    const newCredits = updateFn(currentCredits);

    transaction.update(userRef, {
      credits: newCredits,
    });

    return newCredits;
  });
};

export const incrementCredits = async (userId: string, amount: number) => {
  return await getUserRef(userId).update({
    credits: firestore.FieldValue.increment(amount),
  });
};

/** The fields of `users/{uid}` that decide whether a user can generate. */
export type GenerationQuota = {
  credits: number;
  banned: boolean;
  /** UTC day of `dailyCount`, as YYYY-MM-DD. */
  dailyDate: string;
  dailyCount: number;
};

const toCount = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

export const readGenerationQuota = (
  data: FirebaseFirestore.DocumentData | undefined,
): GenerationQuota => ({
  credits: toCount(data?.credits),
  banned: data?.banned === true,
  dailyDate: typeof data?.dailyDate === 'string' ? data.dailyDate : '',
  dailyCount: toCount(data?.dailyCount),
});

/** Reads the user's quota in a transaction, before any write. */
export const getGenerationQuota = async (
  transaction: FirebaseFirestore.Transaction,
  userId: string,
): Promise<GenerationQuota> => {
  const userDoc = await transaction.get(getUserRef(userId));
  if (!userDoc.exists) {
    throw new NotFoundError('User profile not found.');
  }
  return readGenerationQuota(userDoc.data());
};

export const setGenerationQuota = (
  transaction: FirebaseFirestore.Transaction,
  userId: string,
  quota: GenerationQuota,
) => {
  transaction.update(getUserRef(userId), {
    credits: quota.credits,
    dailyDate: quota.dailyDate,
    dailyCount: quota.dailyCount,
  });
};

/**
 * Reads the user's quota, applies `updateFn` and writes the result in one
 * transaction. Errors thrown by `updateFn` abort the transaction.
 */
export const runGenerationQuotaTransaction = (
  userId: string,
  updateFn: (quota: GenerationQuota) => GenerationQuota,
) =>
  db.runTransaction(async (transaction) => {
    const next = updateFn(await getGenerationQuota(transaction, userId));
    setGenerationQuota(transaction, userId, next);
    return next;
  });

/** Deletes `users/{uid}` with its generated images, artworks and albums. */
export const deleteUserDocuments = (userId: string) =>
  db.recursiveDelete(getUserRef(userId));

/** Deletes all files of the user: avatars, artworks and profile pictures. */
export const deleteUserFiles = async (userId: string): Promise<void> => {
  await bucket.deleteFiles({ prefix: `users/${userId}/`, force: true });
};

/** Deletes the Firebase sign-in. A user who is already gone is not an error. */
export const deleteAuthUser = async (userId: string): Promise<void> => {
  try {
    await admin.auth().deleteUser(userId);
  } catch (error) {
    if ((error as { code?: string }).code !== 'auth/user-not-found') {
      throw error;
    }
  }
};
