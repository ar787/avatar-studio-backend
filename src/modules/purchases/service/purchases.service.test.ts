import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { RevenueCatPurchase } from '../providers/revenuecat.client.js';
import type { PurchaseOutcome, RevenueCatEvent } from '../types.js';

const mockFindPurchase = vi.hoisted(() =>
  vi.fn<(transactionId: string) => Promise<RevenueCatPurchase | undefined>>(),
);
const mockApplyPurchaseChange = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<PurchaseOutcome>>(),
);

const mockConfig = vi.hoisted(() => ({ purchaseTesters: ['tester-uid'] }));

vi.mock('@/config/config.js', () => ({ default: mockConfig }));
vi.mock('../providers/revenuecat.client.js', () => ({
  findPurchase: mockFindPurchase,
}));
vi.mock('../purchases.repository.js', () => ({
  applyPurchaseChange: mockApplyPurchaseChange,
}));

import { handleRevenueCatEvent, syncPurchase } from './purchases.service.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from '@/utils/errors/ApiErrors.js';

const UID = 'firebase-uid';
const TESTER_UID = 'tester-uid';
const TRANSACTION_ID = '2000000123456789';

const revenueCatPurchase = (
  overrides: Partial<RevenueCatPurchase> = {},
): RevenueCatPurchase => ({
  customerId: UID,
  originalCustomerId: UID,
  productId: 'com.avatarstudio.credits.60',
  status: 'owned',
  store: 'app_store',
  environment: 'production',
  ...overrides,
});

const event = (overrides: Partial<RevenueCatEvent> = {}): RevenueCatEvent => ({
  id: 'event-1',
  type: 'NON_RENEWING_PURCHASE',
  appUserId: UID,
  aliases: [UID],
  productId: 'com.avatarstudio.credits.150',
  transactionId: TRANSACTION_ID,
  store: 'app_store',
  environment: 'sandbox',
  ...overrides,
});

const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

beforeEach(() => {
  vi.clearAllMocks();
  warn.mockClear();
  mockApplyPurchaseChange.mockResolvedValue({ credits: 65, changed: true });
});

// ── syncPurchase ───────────────────────────────────────────────────────────

describe('syncPurchase', () => {
  it('grants the pack of a purchase that belongs to the user', async () => {
    mockFindPurchase.mockResolvedValue(revenueCatPurchase());

    const result = await syncPurchase(UID, TRANSACTION_ID);

    expect(result).toEqual({ credits: 65, granted: true });
    expect(mockFindPurchase).toHaveBeenCalledWith(TRANSACTION_ID);
    expect(mockApplyPurchaseChange).toHaveBeenCalledWith(
      {
        transactionId: TRANSACTION_ID,
        uid: UID,
        productId: 'com.avatarstudio.credits.60',
        credits: 60,
        store: 'app_store',
        environment: 'production',
      },
      'grant',
      'sync',
    );
  });

  it('reports granted: false when the webhook already granted it', async () => {
    mockFindPurchase.mockResolvedValue(revenueCatPurchase());
    mockApplyPurchaseChange.mockResolvedValue({ credits: 65, changed: false });

    const result = await syncPurchase(UID, TRANSACTION_ID);

    expect(result).toEqual({ credits: 65, granted: false });
  });

  it('accepts a purchase whose original customer is the user', async () => {
    mockFindPurchase.mockResolvedValue(
      revenueCatPurchase({ customerId: 'merged-id' }),
    );

    await expect(syncPurchase(UID, TRANSACTION_ID)).resolves.toEqual({
      credits: 65,
      granted: true,
    });
  });

  it('accepts a website purchase, which has its own customer', async () => {
    mockFindPurchase.mockResolvedValue(
      revenueCatPurchase({
        customerId: `${UID}:5f0c`,
        originalCustomerId: `${UID}:5f0c`,
      }),
    );

    await expect(syncPurchase(UID, TRANSACTION_ID)).resolves.toEqual({
      credits: 65,
      granted: true,
    });
    expect(mockApplyPurchaseChange).toHaveBeenCalledWith(
      expect.objectContaining({ uid: UID }),
      'grant',
      'sync',
    );
  });

  it('records a refunded purchase as refunded and grants nothing', async () => {
    mockFindPurchase.mockResolvedValue(
      revenueCatPurchase({ status: 'refunded' }),
    );
    mockApplyPurchaseChange.mockResolvedValue({ credits: 5, changed: true });

    const result = await syncPurchase(UID, TRANSACTION_ID);

    expect(result).toEqual({ credits: 5, granted: false });
    expect(mockApplyPurchaseChange).toHaveBeenCalledWith(
      expect.objectContaining({ transactionId: TRANSACTION_ID }),
      'refund',
      'sync',
    );
  });

  it('throws NotFoundError when RevenueCat does not know the purchase yet', async () => {
    mockFindPurchase.mockResolvedValue(undefined);

    await expect(syncPurchase(UID, TRANSACTION_ID)).rejects.toThrow(
      NotFoundError,
    );
    expect(mockApplyPurchaseChange).not.toHaveBeenCalled();
  });

  it("throws ForbiddenError for another user's purchase", async () => {
    mockFindPurchase.mockResolvedValue(
      revenueCatPurchase({
        customerId: `someone-else:${UID}`,
        originalCustomerId: 'someone-else',
      }),
    );

    await expect(syncPurchase(UID, TRANSACTION_ID)).rejects.toThrow(
      ForbiddenError,
    );
    expect(mockApplyPurchaseChange).not.toHaveBeenCalled();
  });

  it('throws BadRequestError for a product that is not a credit pack', async () => {
    mockFindPurchase.mockResolvedValue(
      revenueCatPurchase({ productId: 'com.avatarstudio.premium.monthly' }),
    );

    await expect(syncPurchase(UID, TRANSACTION_ID)).rejects.toThrow(
      BadRequestError,
    );
    expect(mockApplyPurchaseChange).not.toHaveBeenCalled();
  });
});

describe('syncPurchase of a website purchase', () => {
  it('grants a real purchase to every user', async () => {
    mockFindPurchase.mockResolvedValue(
      revenueCatPurchase({ store: 'rc_billing' }),
    );

    await expect(syncPurchase(UID, 'txRcb1')).resolves.toEqual({
      credits: 65,
      granted: true,
    });
  });

  it('refuses a test purchase of a user who is not a tester', async () => {
    mockFindPurchase.mockResolvedValue(
      revenueCatPurchase({ store: 'rc_billing', environment: 'sandbox' }),
    );

    await expect(syncPurchase(UID, 'txRcb1')).rejects.toThrow(ForbiddenError);
    expect(mockApplyPurchaseChange).not.toHaveBeenCalled();
  });

  it('grants a test purchase to a tester', async () => {
    mockFindPurchase.mockResolvedValue(
      revenueCatPurchase({
        customerId: TESTER_UID,
        store: 'rc_billing',
        environment: 'sandbox',
      }),
    );

    await expect(syncPurchase(TESTER_UID, 'txRcb1')).resolves.toEqual({
      credits: 65,
      granted: true,
    });
  });
});

// ── handleRevenueCatEvent ──────────────────────────────────────────────────

describe('handleRevenueCatEvent', () => {
  it.each([
    ['NON_RENEWING_PURCHASE', 'grant'],
    ['CANCELLATION', 'refund'],
    ['REFUND_REVERSED', 'reverse-refund'],
  ])('applies %s as %s', async (type, change) => {
    await handleRevenueCatEvent(event({ type }));

    expect(mockApplyPurchaseChange).toHaveBeenCalledWith(
      {
        transactionId: TRANSACTION_ID,
        uid: UID,
        productId: 'com.avatarstudio.credits.150',
        credits: 150,
        store: 'app_store',
        environment: 'sandbox',
      },
      change,
      'webhook',
    );
  });

  it.each(['TEST', 'INITIAL_PURCHASE', 'TRANSFER'])(
    'ignores %s events',
    async (type) => {
      await handleRevenueCatEvent(event({ type }));

      expect(mockApplyPurchaseChange).not.toHaveBeenCalled();
    },
  );

  it('ignores products that are not credit packs', async () => {
    await handleRevenueCatEvent(
      event({ productId: 'com.avatarstudio.premium.monthly' }),
    );

    expect(mockApplyPurchaseChange).not.toHaveBeenCalled();
  });

  it('uses a known alias when the app user ID is anonymous', async () => {
    await handleRevenueCatEvent(
      event({
        appUserId: '$RCAnonymousID:abc',
        aliases: ['$RCAnonymousID:abc', UID],
      }),
    );

    expect(mockApplyPurchaseChange).toHaveBeenCalledWith(
      expect.objectContaining({ uid: UID }),
      'grant',
      'webhook',
    );
  });

  it('skips an event with only anonymous IDs', async () => {
    await handleRevenueCatEvent(
      event({
        appUserId: '$RCAnonymousID:abc',
        aliases: ['$RCAnonymousID:abc'],
      }),
    );

    expect(mockApplyPurchaseChange).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('skips an event with an invalid transaction ID', async () => {
    await handleRevenueCatEvent(event({ transactionId: 'a/b' }));

    expect(mockApplyPurchaseChange).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('drops an event for an unknown user without failing', async () => {
    mockApplyPurchaseChange.mockRejectedValue(
      new NotFoundError('User profile not found.'),
    );

    await expect(handleRevenueCatEvent(event())).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('lets other errors through so RevenueCat retries', async () => {
    mockApplyPurchaseChange.mockRejectedValue(new Error('Firestore down'));

    await expect(handleRevenueCatEvent(event())).rejects.toThrow(
      'Firestore down',
    );
  });

  it('grants a real website purchase', async () => {
    await handleRevenueCatEvent(
      event({ store: 'rc_billing', environment: 'production' }),
    );

    expect(mockApplyPurchaseChange).toHaveBeenCalledWith(
      expect.objectContaining({ uid: UID, store: 'rc_billing' }),
      'grant',
      'webhook',
    );
  });

  it('skips a website test purchase of a user who is not a tester', async () => {
    await handleRevenueCatEvent(event({ store: 'rc_billing' }));

    expect(mockApplyPurchaseChange).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('grants a website test purchase to a tester', async () => {
    await handleRevenueCatEvent(
      event({ appUserId: TESTER_UID, aliases: [], store: 'rc_billing' }),
    );

    expect(mockApplyPurchaseChange).toHaveBeenCalledWith(
      expect.objectContaining({ uid: TESTER_UID }),
      'grant',
      'webhook',
    );
  });
});
