import { deleteUserReports } from '@/modules/avatars/avatars.repository.js';
import { deleteUserFeedback } from '@/modules/feedback/feedback.repository.js';
import { unlinkUserPurchases } from '@/modules/purchases/purchases.repository.js';
import * as usersRepository from '../user.repository.js';

/**
 * Deletes a user's account and all data that belongs to it. Every step can
 * run again, so a call that failed part of the way can be repeated.
 *
 * The user document goes first, because purchases are only granted while it
 * exists. The sign-in goes last, so that the user can still try again.
 */
export const deleteAccount = async (userId: string): Promise<void> => {
  await usersRepository.deleteUserDocuments(userId);
  await Promise.all([
    usersRepository.deleteUserFiles(userId),
    deleteUserReports(userId),
    deleteUserFeedback(userId),
    unlinkUserPurchases(userId),
  ]);
  await usersRepository.deleteAuthUser(userId);
};
