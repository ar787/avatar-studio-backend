import { v4 as uuidv4 } from 'uuid';
import {
  ForbiddenError,
  NotFoundError,
  TooManyRequestsError,
} from '@/utils/errors/ApiErrors.js';

import * as usersRepository from '../user.repository.js';
import type { GenerationQuota } from '../user.repository.js';
import config from '@/config/config.js';

export const getUserProfile = async (userId: string) => {
  const doc = await usersRepository.getUserProfileData(userId);

  if (!usersRepository.checkIsDocExists(doc)) {
    throw new NotFoundError('User profile not found in database');
  }

  return doc.data();
};

export const renameUser = (userId: string, newDisplayName: string) => {
  return usersRepository.updateUserProfile(userId, {
    displayName: newDisplayName,
  });
};

export const uploadAvatar = async (
  userId: string,
  file: Express.Multer.File,
) => {
  const downloadToken = uuidv4();
  const storagePath = `users/${userId}/profile-pictures/${file.fieldname}`;

  await usersRepository.uploadImage(storagePath, file, downloadToken);

  const bucketName = config.firebaseStorageBucket;
  const encodedPath = encodeURIComponent(storagePath);
  const permanentUrl = `${config.storageBaseUrl}/${bucketName}/o/${encodedPath}?alt=media&token=${downloadToken}`;

  await usersRepository.updateUserProfile(userId, {
    picture: permanentUrl,
  });

  return {
    picture: permanentUrl,
    message: 'Profile picture has successfully uploaded and updated',
  };
};

export const deductCredits = (userId: string, amount: number) => {
  return usersRepository.runUpdateCreditTransaction(
    userId,
    (currentCredits) => {
      if (currentCredits < amount) {
        throw new ForbiddenError('Insufficient credits.');
      }

      return currentCredits - amount;
    },
  );
};

export const addCredits = async (userId: string, amount: number) => {
  return await usersRepository.incrementCredits(userId, amount);
};

/** The UTC day of a date, as YYYY-MM-DD. */
export const utcDay = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Takes the credits for one generation: 1 for an avatar, more for an
 * artwork. The daily limit is checked before credits, because buying credits
 * does not help a user who hit it.
 */
export const takeGenerationCredit = (
  quota: GenerationQuota,
  today: string,
  dailyLimit: number,
  price = 1,
): GenerationQuota => {
  if (quota.banned) {
    throw new ForbiddenError('This account can no longer generate avatars.');
  }
  const usedToday = quota.dailyDate === today ? quota.dailyCount : 0;
  if (usedToday >= dailyLimit) {
    throw new TooManyRequestsError(
      'Daily generation limit reached. Try again tomorrow.',
    );
  }
  if (quota.credits < price) {
    throw new ForbiddenError('Insufficient credits.');
  }
  return {
    ...quota,
    credits: quota.credits - price,
    dailyDate: today,
    dailyCount: usedToday + 1,
  };
};

/**
 * Gives back the credits of a generation, and the daily slot if it was taken that
 * day and `releaseDailySlot` is set.
 */
export const returnGenerationCredit = (
  quota: GenerationQuota,
  reservedOn: string,
  releaseDailySlot: boolean,
  price = 1,
): GenerationQuota => ({
  ...quota,
  credits: quota.credits + price,
  dailyCount:
    releaseDailySlot && quota.dailyDate === reservedOn
      ? Math.max(0, quota.dailyCount - 1)
      : quota.dailyCount,
});

/** Takes a generation credit and returns the credits left. */
export const reserveGenerationCredit = async (
  userId: string,
  today: string,
) => {
  const next = await usersRepository.runGenerationQuotaTransaction(
    userId,
    (quota) => takeGenerationCredit(quota, today, config.dailyGenerationLimit),
  );
  return next.credits;
};

/** Returns a generation credit taken on `reservedOn` after a failure. */
export const refundGenerationCredit = async (
  userId: string,
  reservedOn: string,
  { releaseDailySlot }: { releaseDailySlot: boolean },
) => {
  await usersRepository.runGenerationQuotaTransaction(userId, (quota) =>
    returnGenerationCredit(quota, reservedOn, releaseDailySlot),
  );
};
