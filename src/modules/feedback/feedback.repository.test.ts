/**
 * Integration tests — requires `firebase emulators:start --only firestore,storage`
 */
import { Timestamp } from 'firebase-admin/firestore';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/config/firebase.js';
import { TestFactory } from '@/test/factories.js';
import {
  NotFoundError,
  TooManyRequestsError,
} from '@/utils/errors/ApiErrors.js';
import { deleteUserFeedback, saveFeedback } from './feedback.repository.js';
import { countFeedback } from './service/feedback.service.js';

const USER_ID = TestFactory.FEEDBACK_USER_ID;
const OTHER_USER_ID = `${USER_ID}-2`;
const USER_IDS = [USER_ID, OTHER_USER_ID];
const TODAY = '2026-12-27';

const userRef = (uid: string) => db.collection('users').doc(uid);
const feedbackOf = async (uid: string) =>
  (await db.collection('feedback').where('userId', '==', uid).get()).docs;
const save = (uid: string, dailyLimit = 5) =>
  saveFeedback(TestFactory.feedback({ userId: uid }), (quota) =>
    countFeedback(quota, TODAY, dailyLimit),
  );

beforeEach(async () => {
  await Promise.all(
    USER_IDS.map((uid) =>
      userRef(uid).set(TestFactory.userProfile({ credits: 5 })),
    ),
  );
});

afterEach(async () => {
  await Promise.all(
    USER_IDS.map(async (uid) => {
      await userRef(uid).delete();
      await Promise.all((await feedbackOf(uid)).map((doc) => doc.ref.delete()));
    }),
  );
});

describe('saveFeedback', () => {
  it('saves the feedback and counts it, and keeps the credits', async () => {
    const feedbackId = await save(USER_ID);

    const saved = await db.collection('feedback').doc(feedbackId).get();
    expect(saved.data()).toEqual({
      ...TestFactory.feedback({ userId: USER_ID }),
      status: 'open',
      createdAt: expect.any(Timestamp),
    });
    expect((await userRef(USER_ID).get()).data()).toMatchObject({
      credits: 5,
      feedbackDate: TODAY,
      feedbackCount: 1,
    });
  });

  it('saves nothing after the daily limit', async () => {
    await save(USER_ID, 1);

    await expect(save(USER_ID, 1)).rejects.toThrow(TooManyRequestsError);

    expect(await feedbackOf(USER_ID)).toHaveLength(1);
  });

  it('keeps the limit when messages arrive at the same time', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 4 }, () => save(USER_ID, 2)),
    );

    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(2);
    expect(await feedbackOf(USER_ID)).toHaveLength(2);
  });

  it('refuses feedback from a user without a profile', async () => {
    await userRef(USER_ID).delete();

    await expect(save(USER_ID)).rejects.toThrow(NotFoundError);

    expect(await feedbackOf(USER_ID)).toHaveLength(0);
  });
});

describe('deleteUserFeedback', () => {
  it('deletes only the feedback of that user', async () => {
    await save(USER_ID);
    await save(USER_ID);
    await save(OTHER_USER_ID);

    await deleteUserFeedback(USER_ID);

    expect(await feedbackOf(USER_ID)).toHaveLength(0);
    expect(await feedbackOf(OTHER_USER_ID)).toHaveLength(1);
  });
});
