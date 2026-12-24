import type { User } from '@/modules/users/types.js';
import * as authRepository from '../auth.repository.js';

const FREE_CREDITS = 5;

/**
 * Creates the user's profile when there is none. New users get free credits,
 * except when the app says that this person deleted an earlier account.
 */
export const initializeUser = async (
  user: User,
  { hadAccount = false }: { hadAccount?: boolean } = {},
) => {
  const isUserExist = await authRepository.findByUserId(user.uid);
  if (isUserExist) {
    return { isNew: false };
  }
  await authRepository.createUserProfile(user, hadAccount ? 0 : FREE_CREDITS);
  return { isNew: true };
};
