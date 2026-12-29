import config from '@/config/config.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from '@/utils/errors/ApiErrors.js';
import * as purchasesRepository from '../purchases.repository.js';
import * as revenueCat from '../providers/revenuecat.client.js';
import { creditsForProduct } from '../credit-packs.js';
import {
  customerUserId,
  firebaseUserId,
  isValidTransactionId,
  isWebTestPurchase,
} from '../purchases.utils.js';
import type {
  CreditPurchase,
  PurchaseChange,
  RevenueCatEvent,
  SyncResult,
} from '../types.js';

/** Test purchases on the website give credits only to PURCHASE_TESTERS. */
const isRefusedTestPurchase = (purchase: CreditPurchase) =>
  isWebTestPurchase(purchase) && !config.purchaseTesters.includes(purchase.uid);

/**
 * Grants a purchase the app has just made, without waiting for RevenueCat's
 * webhook. RevenueCat must already know the purchase, and it must belong to
 * the signed-in user.
 */
export const syncPurchase = async (
  uid: string,
  transactionId: string,
): Promise<SyncResult> => {
  const purchase = await revenueCat.findPurchase(transactionId);

  if (!purchase) {
    throw new NotFoundError('Purchase not found yet. Try again shortly.');
  }

  const owners = [purchase.customerId, purchase.originalCustomerId];
  if (!owners.some((customerId) => customerUserId(customerId) === uid)) {
    throw new ForbiddenError('This purchase belongs to another account.');
  }

  const credits = creditsForProduct(purchase.productId);
  if (credits === undefined) {
    throw new BadRequestError('This purchase is not a credit pack.');
  }

  const creditPurchase: CreditPurchase = {
    transactionId,
    uid,
    productId: purchase.productId,
    credits,
    store: purchase.store,
    environment: purchase.environment,
  };
  if (isRefusedTestPurchase(creditPurchase)) {
    throw new ForbiddenError('Test purchases need a tester account.');
  }

  const change: PurchaseChange =
    purchase.status === 'refunded' ? 'refund' : 'grant';
  const outcome = await purchasesRepository.applyPurchaseChange(
    creditPurchase,
    change,
    'sync',
  );

  return {
    credits: outcome.credits,
    granted: change === 'grant' && outcome.changed,
  };
};

const CHANGES: ReadonlyMap<string, PurchaseChange> = new Map([
  ['NON_RENEWING_PURCHASE', 'grant'],
  ['CANCELLATION', 'refund'],
  ['REFUND_REVERSED', 'reverse-refund'],
]);

const skip = (event: RevenueCatEvent, reason: string) => {
  // eslint-disable-next-line no-console
  console.warn(`[revenuecat] Skipped ${event.type} ${event.id}: ${reason}`);
};

/**
 * Applies a RevenueCat webhook event. Events that are not about a credit
 * pack are ignored. An event for an unknown user is logged and dropped,
 * because RevenueCat's retries cannot fix it.
 */
export const handleRevenueCatEvent = async (event: RevenueCatEvent) => {
  const change = CHANGES.get(event.type);
  if (!change) {
    return;
  }

  const credits = creditsForProduct(event.productId);
  if (credits === undefined) {
    return;
  }

  const uid = firebaseUserId(event);
  if (!uid) {
    skip(event, 'no Firebase user ID');
    return;
  }

  if (!isValidTransactionId(event.transactionId)) {
    skip(event, 'invalid transaction ID');
    return;
  }

  const purchase: CreditPurchase = {
    transactionId: event.transactionId,
    uid,
    productId: event.productId,
    credits,
    store: event.store,
    environment: event.environment,
  };
  if (isRefusedTestPurchase(purchase)) {
    skip(event, `test purchase by ${uid}, who is not a tester`);
    return;
  }

  try {
    await purchasesRepository.applyPurchaseChange(purchase, change, 'webhook');
  } catch (error) {
    if (error instanceof NotFoundError) {
      skip(event, `user ${uid} not found`);
      return;
    }
    throw error;
  }
};
