import { db, firestore } from '@/config/firebase.js';
import { NotFoundError } from '@/utils/errors/ApiErrors.js';
import { getUserRef } from '@/modules/users/user.repository.js';
import { nextPurchaseState } from './purchases.utils.js';
import type {
  CreditPurchase,
  GrantSource,
  PurchaseChange,
  PurchaseOutcome,
  PurchaseState,
} from './types.js';

export const getPurchaseRef = (transactionId: string) =>
  db.collection('purchases').doc(transactionId);

const toCount = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

const readPurchaseState = (
  data: FirebaseFirestore.DocumentData | undefined,
): PurchaseState | undefined => {
  if (!data) {
    return undefined;
  }
  return {
    status: data.status === 'refunded' ? 'refunded' : 'granted',
    credits: toCount(data.credits),
    creditsRevoked: toCount(data.creditsRevoked),
    grantedBy:
      data.grantedBy === 'sync' || data.grantedBy === 'webhook'
        ? data.grantedBy
        : null,
  };
};

/**
 * Applies a purchase event to `purchases/{transactionId}` and the balance of
 * the user who owns the purchase, in one transaction. A purchase that is
 * already recorded keeps its user, whoever the event names.
 */
export const applyPurchaseChange = (
  purchase: CreditPurchase,
  change: PurchaseChange,
  source: GrantSource,
): Promise<PurchaseOutcome> => {
  const purchaseRef = getPurchaseRef(purchase.transactionId);

  return db.runTransaction(async (transaction) => {
    const purchaseDoc = await transaction.get(purchaseRef);
    const existing = purchaseDoc.data();
    const uid = typeof existing?.uid === 'string' ? existing.uid : purchase.uid;
    const userRef = getUserRef(uid);
    const userDoc = await transaction.get(userRef);

    if (!userDoc.exists) {
      throw new NotFoundError('User profile not found.');
    }

    const balance = toCount(userDoc.data()?.credits);
    const next = nextPurchaseState(
      readPurchaseState(existing),
      purchase.credits,
      balance,
      change,
      source,
    );

    if (!next) {
      return { credits: balance, changed: false };
    }

    const now = firestore.FieldValue.serverTimestamp();
    const timestamps =
      change === 'refund' ? { refundedAt: now } : { updatedAt: now };

    if (existing) {
      transaction.update(purchaseRef, { ...next.state, ...timestamps });
    } else {
      transaction.create(purchaseRef, {
        ...next.state,
        uid,
        productId: purchase.productId,
        store: purchase.store,
        environment: purchase.environment,
        createdAt: now,
        ...timestamps,
      });
    }

    const credits = balance + next.balanceChange;
    if (next.balanceChange !== 0) {
      transaction.update(userRef, { credits });
    }

    return { credits, changed: true };
  });
};

/**
 * Removes the user ID from a deleted user's purchases. The records stay, so
 * that a transaction is never granted twice and refunds can be traced.
 */
export const unlinkUserPurchases = async (userId: string): Promise<void> => {
  const snapshot = await db
    .collection('purchases')
    .where('uid', '==', userId)
    .get();

  await Promise.all(
    snapshot.docs.map((doc) =>
      doc.ref.update({
        uid: firestore.FieldValue.delete(),
        accountDeletedAt: firestore.FieldValue.serverTimestamp(),
      }),
    ),
  );
};
