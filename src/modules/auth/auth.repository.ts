import { db } from '@/config/firebase.js';
import normalizeEmailToName from '@/utils/normalizeEmailToName.js';
import type { User } from '@/modules/users/types.js';
import { userProfileConverter } from '@/modules/users/converter.js';

export const createUserProfile = (user: User, credits: number) => {
  const userRef = db
    .collection('users')
    .doc(user.uid)
    .withConverter(userProfileConverter);

  return userRef.set({
    email: user.email,
    displayName: user.displayName || normalizeEmailToName(user.email),
    emailVerified: user.emailVerified,
    picture: user.picture,
    createdAt: new Date(),
    isPremium: false,
    credits,
  });
};

export const findByUserId = async (userId: string) => {
  const userDoc = await db.collection('users').doc(userId).get();
  return userDoc.exists;
};
