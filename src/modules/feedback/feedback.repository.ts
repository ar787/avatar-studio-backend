import { FieldValue } from 'firebase-admin/firestore';

import { db } from '@/config/firebase.js';
import { getUserRef } from '@/modules/users/user.repository.js';
import { NotFoundError } from '@/utils/errors/ApiErrors.js';
import type { Feedback, FeedbackQuota } from './types.js';

const feedbackCollection = () => db.collection('feedback');

const readFeedbackQuota = (
  data: FirebaseFirestore.DocumentData | undefined,
): FeedbackQuota => ({
  feedbackDate: typeof data?.feedbackDate === 'string' ? data.feedbackDate : '',
  feedbackCount:
    typeof data?.feedbackCount === 'number' ? data.feedbackCount : 0,
});

/**
 * Saves feedback in `feedback/{feedbackId}` and the user's new daily count in
 * one transaction. Errors thrown by `updateQuota` abort it. Returns the ID.
 */
export const saveFeedback = (
  feedback: Feedback,
  updateQuota: (quota: FeedbackQuota) => FeedbackQuota,
): Promise<string> => {
  const feedbackRef = feedbackCollection().doc();
  const userRef = getUserRef(feedback.userId);

  return db.runTransaction(async (transaction) => {
    const userDoc = await transaction.get(userRef);
    if (!userDoc.exists) {
      throw new NotFoundError('User profile not found.');
    }
    const quota = updateQuota(readFeedbackQuota(userDoc.data()));

    transaction.update(userRef, { ...quota });
    transaction.set(feedbackRef, {
      ...feedback,
      status: 'open',
      createdAt: FieldValue.serverTimestamp(),
    });
    return feedbackRef.id;
  });
};

/** Deletes the feedback that a user sent. */
export const deleteUserFeedback = async (userId: string): Promise<void> => {
  const snapshot = await feedbackCollection()
    .where('userId', '==', userId)
    .get();

  await Promise.all(snapshot.docs.map((doc) => doc.ref.delete()));
};
