/**
 * Integration tests — requires `firebase emulators:start --only firestore,storage`
 */
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import admin from 'firebase-admin';
import { bucket, db } from '@/config/firebase.js';
import { applyPurchaseChange } from '@/modules/purchases/purchases.repository.js';
import { TestFactory } from '@/test/factories.js';
import { deleteAccount } from './account-deletion.service.js';

const USER_ID = TestFactory.DELETED_USER_ID;
// Starts with the deleted user's ID, to catch a storage prefix that is too short.
const OTHER_USER_ID = `${USER_ID}-2`;
const USER_IDS = [USER_ID, OTHER_USER_ID];

const purchaseOf = (uid: string) =>
  TestFactory.creditPurchase({ uid, transactionId: `deletion-${uid}` });
const userRef = (uid: string) => db.collection('users').doc(uid);
const reportRef = (uid: string) =>
  db.collection('reports').doc(`report-${uid}`);
const feedbackRef = (uid: string) =>
  db.collection('feedback').doc(`feedback-${uid}`);
const purchaseRef = (uid: string) =>
  db.collection('purchases').doc(purchaseOf(uid).transactionId);
const filesOf = (uid: string) => [
  `users/${uid}/generated-avatars/img.png`,
  `users/${uid}/artworks/artwork-1/preview.mp4`,
  `users/${uid}/profile-pictures/picture`,
  `reports/report-${uid}.png`,
];

async function createAccount(uid: string) {
  await userRef(uid).set(TestFactory.userProfile({ credits: 5 }));
  await userRef(uid)
    .collection('generated-images')
    .doc('image-1')
    .set(TestFactory.generatedImage(uid));
  await userRef(uid)
    .collection('artworks')
    .doc('artwork-1')
    .set(TestFactory.artwork());
  const albumRef = userRef(uid).collection('albums').doc('album-1');
  await albumRef.set(TestFactory.albumData(uid));
  await albumRef
    .collection('avatars')
    .doc('avatar-1')
    .set(TestFactory.albumAvatarData());
  await reportRef(uid).set({
    userId: uid,
    prompt: 'a cat',
    imagePath: `reports/report-${uid}.png`,
  });
  await feedbackRef(uid).set(TestFactory.feedback({ userId: uid }));
  await applyPurchaseChange(purchaseOf(uid), 'grant', 'sync');
  await Promise.all(
    filesOf(uid).map((path) => bucket.file(path).save(Buffer.from('image'))),
  );
}

async function documentsOf(uid: string) {
  const album = userRef(uid).collection('albums').doc('album-1');
  const refs = {
    profile: userRef(uid),
    image: userRef(uid).collection('generated-images').doc('image-1'),
    artwork: userRef(uid).collection('artworks').doc('artwork-1'),
    album,
    albumAvatar: album.collection('avatars').doc('avatar-1'),
    report: reportRef(uid),
    feedback: feedbackRef(uid),
  };
  const names: string[] = [];
  for (const [name, ref] of Object.entries(refs)) {
    if ((await ref.get()).exists) {
      names.push(name);
    }
  }
  return names;
}

async function existingFilesOf(uid: string) {
  const found: string[] = [];
  for (const path of filesOf(uid)) {
    const [exists] = await bucket.file(path).exists();
    if (exists) {
      found.push(path);
    }
  }
  return found;
}

const deleteUser = vi.spyOn(admin.auth(), 'deleteUser');

beforeEach(async () => {
  deleteUser.mockReset();
  deleteUser.mockResolvedValue(undefined);
  await Promise.all(USER_IDS.map(createAccount));
});

afterEach(async () => {
  await Promise.all(
    USER_IDS.map(async (uid) => {
      await db.recursiveDelete(userRef(uid));
      await reportRef(uid).delete();
      await feedbackRef(uid).delete();
      await purchaseRef(uid).delete();
      await Promise.all(
        filesOf(uid).map((path) =>
          bucket.file(path).delete({ ignoreNotFound: true }),
        ),
      );
    }),
  );
});

describe('deleteAccount', () => {
  it('deletes the documents, files, reports, feedback and sign-in of the user', async () => {
    await deleteAccount(USER_ID);

    expect(await documentsOf(USER_ID)).toEqual([]);
    expect(await existingFilesOf(USER_ID)).toEqual([]);
    expect(deleteUser).toHaveBeenCalledExactlyOnceWith(USER_ID);
  });

  it('keeps the data of other users', async () => {
    await deleteAccount(USER_ID);

    expect(await documentsOf(OTHER_USER_ID)).toEqual([
      'profile',
      'image',
      'artwork',
      'album',
      'albumAvatar',
      'report',
      'feedback',
    ]);
    expect(await existingFilesOf(OTHER_USER_ID)).toEqual(
      filesOf(OTHER_USER_ID),
    );
    const purchase = (await purchaseRef(OTHER_USER_ID).get()).data();
    expect(purchase?.uid).toBe(OTHER_USER_ID);
    expect(purchase).not.toHaveProperty('accountDeletedAt');
  });

  it('keeps the purchase record, but without the user ID', async () => {
    await deleteAccount(USER_ID);

    const purchase = (await purchaseRef(USER_ID).get()).data();
    expect(purchase).toMatchObject({
      status: 'granted',
      credits: 20,
      accountDeletedAt: expect.anything(),
    });
    expect(purchase).not.toHaveProperty('uid');
  });

  it('never grants the purchase again to a new account', async () => {
    await deleteAccount(USER_ID);

    const outcome = await applyPurchaseChange(
      { ...purchaseOf(USER_ID), uid: OTHER_USER_ID },
      'grant',
      'sync',
    );

    expect(outcome).toEqual({ credits: 25, changed: false });
  });

  it('can run again after the sign-in could not be deleted', async () => {
    deleteUser.mockRejectedValueOnce(new Error('auth is down'));
    await expect(deleteAccount(USER_ID)).rejects.toThrow('auth is down');

    await deleteAccount(USER_ID);

    expect(deleteUser).toHaveBeenCalledTimes(2);
    expect(await documentsOf(USER_ID)).toEqual([]);
  });

  it('succeeds when the sign-in is already gone', async () => {
    deleteUser.mockRejectedValue(
      Object.assign(new Error('no user'), { code: 'auth/user-not-found' }),
    );

    await expect(deleteAccount(USER_ID)).resolves.toBeUndefined();
  });

  it('keeps the sign-in when the data could not be deleted', async () => {
    const deleteFiles = vi
      .spyOn(bucket, 'deleteFiles')
      .mockRejectedValueOnce(new Error('storage is down') as never);

    await expect(deleteAccount(USER_ID)).rejects.toThrow('storage is down');

    expect(deleteUser).not.toHaveBeenCalled();
    deleteFiles.mockRestore();
  });
});
