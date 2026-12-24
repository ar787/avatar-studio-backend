/**
 * Integration tests — requires `firebase emulators:start --only firestore,storage`
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { db } from '@/config/firebase.js';
import { applyPurchaseChange, getPurchaseRef } from './purchases.repository.js';
import { userProfileConverter } from '@/modules/users/converter.js';
import { NotFoundError } from '@/utils/errors/ApiErrors.js';
import { TestFactory } from '@/test/factories.js';

const USER_ID = TestFactory.PURCHASES_USER_ID;
const OTHER_USER_ID = `${USER_ID}-other`;
const PURCHASE = TestFactory.creditPurchase();

async function createUser(userId: string, credits: number) {
  await db
    .collection('users')
    .doc(userId)
    .withConverter(userProfileConverter)
    .set(TestFactory.userProfile({ credits }));
}

async function creditsOf(userId: string) {
  const doc = await db.collection('users').doc(userId).get();
  return doc.data()?.credits;
}

async function purchaseRecord() {
  const doc = await getPurchaseRef(PURCHASE.transactionId).get();
  return doc.data();
}

beforeEach(async () => {
  await createUser(USER_ID, 5);
  await createUser(OTHER_USER_ID, 5);
});

afterEach(async () => {
  await getPurchaseRef(PURCHASE.transactionId).delete();
  await db.collection('users').doc(USER_ID).delete();
  await db.collection('users').doc(OTHER_USER_ID).delete();
});

describe('applyPurchaseChange', () => {
  it('grants a new purchase and records it', async () => {
    const outcome = await applyPurchaseChange(PURCHASE, 'grant', 'sync');

    expect(outcome).toEqual({ credits: 25, changed: true });
    expect(await creditsOf(USER_ID)).toBe(25);
    expect(await purchaseRecord()).toMatchObject({
      uid: USER_ID,
      productId: PURCHASE.productId,
      credits: 20,
      store: 'app_store',
      environment: 'production',
      status: 'granted',
      grantedBy: 'sync',
      creditsRevoked: 0,
    });
  });

  it('grants a purchase only once when sync and webhook both arrive', async () => {
    await applyPurchaseChange(PURCHASE, 'grant', 'sync');

    const outcome = await applyPurchaseChange(PURCHASE, 'grant', 'webhook');

    expect(outcome).toEqual({ credits: 25, changed: false });
    expect(await creditsOf(USER_ID)).toBe(25);
    expect((await purchaseRecord())?.grantedBy).toBe('sync');
  });

  it('grants once when two grants run at the same time', async () => {
    const outcomes = await Promise.all([
      applyPurchaseChange(PURCHASE, 'grant', 'sync'),
      applyPurchaseChange(PURCHASE, 'grant', 'webhook'),
    ]);

    expect(outcomes.filter((outcome) => outcome.changed)).toHaveLength(1);
    expect(await creditsOf(USER_ID)).toBe(25);
  });

  it('takes a refunded pack back, down to a balance of 0', async () => {
    await applyPurchaseChange(PURCHASE, 'grant', 'sync');
    await db.collection('users').doc(USER_ID).update({ credits: 8 });

    const outcome = await applyPurchaseChange(PURCHASE, 'refund', 'webhook');

    expect(outcome).toEqual({ credits: 0, changed: true });
    expect(await creditsOf(USER_ID)).toBe(0);
    expect(await purchaseRecord()).toMatchObject({
      status: 'refunded',
      creditsRevoked: 8,
      refundedAt: expect.anything(),
    });
  });

  it('never grants a purchase whose refund arrived first', async () => {
    await applyPurchaseChange(PURCHASE, 'refund', 'webhook');

    const outcome = await applyPurchaseChange(PURCHASE, 'grant', 'sync');

    expect(outcome).toEqual({ credits: 5, changed: false });
    expect(await creditsOf(USER_ID)).toBe(5);
    expect(await purchaseRecord()).toMatchObject({
      status: 'refunded',
      grantedBy: null,
    });
  });

  it('returns the credits a reversed refund took', async () => {
    await applyPurchaseChange(PURCHASE, 'grant', 'sync');
    await applyPurchaseChange(PURCHASE, 'refund', 'webhook');

    const outcome = await applyPurchaseChange(
      PURCHASE,
      'reverse-refund',
      'webhook',
    );

    expect(outcome).toEqual({ credits: 25, changed: true });
    expect(await purchaseRecord()).toMatchObject({
      status: 'granted',
      creditsRevoked: 0,
      grantedBy: 'sync',
    });
  });

  it('keeps the purchase with the user who received it', async () => {
    await applyPurchaseChange(PURCHASE, 'grant', 'sync');

    await applyPurchaseChange(
      { ...PURCHASE, uid: OTHER_USER_ID },
      'refund',
      'webhook',
    );

    expect(await creditsOf(USER_ID)).toBe(5);
    expect(await creditsOf(OTHER_USER_ID)).toBe(5);
  });

  it('throws NotFoundError for an unknown user and records nothing', async () => {
    await expect(
      applyPurchaseChange(
        { ...PURCHASE, uid: 'does-not-exist' },
        'grant',
        'sync',
      ),
    ).rejects.toThrow(NotFoundError);
    expect(await purchaseRecord()).toBeUndefined();
  });
});
