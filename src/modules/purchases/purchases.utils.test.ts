import { describe, it, expect } from 'vitest';
import {
  firebaseUserId,
  isValidTransactionId,
  isWebTestPurchase,
  nextPurchaseState,
  parseRevenueCatEvent,
} from './purchases.utils.js';
import type { PurchaseState, RevenueCatEvent } from './types.js';
import { TestFactory } from '@/test/factories.js';

const granted: PurchaseState = {
  status: 'granted',
  credits: 60,
  creditsRevoked: 0,
  grantedBy: 'sync',
};

// ── nextPurchaseState ──────────────────────────────────────────────────────

describe('nextPurchaseState', () => {
  describe('grant', () => {
    it('records a new purchase and adds the pack', () => {
      expect(nextPurchaseState(undefined, 60, 5, 'grant', 'sync')).toEqual({
        state: granted,
        balanceChange: 60,
      });
    });

    it('changes nothing for a purchase that is already recorded', () => {
      expect(nextPurchaseState(granted, 60, 65, 'grant', 'webhook')).toBe(
        undefined,
      );
    });

    it('does not grant a purchase that was refunded first', () => {
      const refunded: PurchaseState = {
        ...granted,
        status: 'refunded',
        grantedBy: null,
      };

      expect(nextPurchaseState(refunded, 60, 5, 'grant', 'sync')).toBe(
        undefined,
      );
    });
  });

  describe('refund', () => {
    it('takes the whole pack back when the balance covers it', () => {
      expect(nextPurchaseState(granted, 60, 65, 'refund', 'webhook')).toEqual({
        state: { ...granted, status: 'refunded', creditsRevoked: 60 },
        balanceChange: -60,
      });
    });

    it('stops at a balance of 0 when credits were already spent', () => {
      expect(nextPurchaseState(granted, 60, 12, 'refund', 'webhook')).toEqual({
        state: { ...granted, status: 'refunded', creditsRevoked: 12 },
        balanceChange: -12,
      });
    });

    it('takes nothing from an empty balance', () => {
      expect(nextPurchaseState(granted, 60, 0, 'refund', 'webhook')).toEqual({
        state: { ...granted, status: 'refunded', creditsRevoked: 0 },
        balanceChange: 0,
      });
    });

    it('records a refund that arrives before the grant', () => {
      expect(nextPurchaseState(undefined, 60, 5, 'refund', 'webhook')).toEqual({
        state: {
          status: 'refunded',
          credits: 60,
          creditsRevoked: 0,
          grantedBy: null,
        },
        balanceChange: 0,
      });
    });

    it('changes nothing for a second refund', () => {
      const refunded: PurchaseState = {
        ...granted,
        status: 'refunded',
        creditsRevoked: 60,
      };

      expect(nextPurchaseState(refunded, 60, 5, 'refund', 'webhook')).toBe(
        undefined,
      );
    });
  });

  describe('reverse-refund', () => {
    it('returns the credits the refund took', () => {
      const refunded: PurchaseState = {
        ...granted,
        status: 'refunded',
        creditsRevoked: 12,
      };

      expect(
        nextPurchaseState(refunded, 60, 0, 'reverse-refund', 'webhook'),
      ).toEqual({ state: granted, balanceChange: 12 });
    });

    it('grants the whole pack when the refund came before the grant', () => {
      const refunded: PurchaseState = {
        ...granted,
        status: 'refunded',
        grantedBy: null,
      };

      expect(
        nextPurchaseState(refunded, 60, 5, 'reverse-refund', 'webhook'),
      ).toEqual({
        state: { ...granted, grantedBy: 'webhook' },
        balanceChange: 60,
      });
    });

    it('grants an unknown purchase', () => {
      expect(
        nextPurchaseState(undefined, 60, 5, 'reverse-refund', 'webhook'),
      ).toEqual({
        state: { ...granted, grantedBy: 'webhook' },
        balanceChange: 60,
      });
    });

    it('changes nothing for a purchase that was never refunded', () => {
      expect(
        nextPurchaseState(granted, 60, 65, 'reverse-refund', 'webhook'),
      ).toBe(undefined);
    });
  });
});

// ── isValidTransactionId ───────────────────────────────────────────────────

describe('isValidTransactionId', () => {
  it.each(['2000000123456789', 'rcb_sb_1a2b3c', 'GPA.1234-5678-9012-34567'])(
    'accepts %s',
    (value) => {
      expect(isValidTransactionId(value)).toBe(true);
    },
  );

  it.each([
    ['an empty string', ''],
    ['a path', 'a/b'],
    ['a dot', '.'],
    ['a reserved ID', '__abc__'],
    ['a space', '1 2'],
    ['a long string', '1'.repeat(201)],
    ['a number', 2000000123456789],
    ['undefined', undefined],
  ])('refuses %s', (_, value) => {
    expect(isValidTransactionId(value)).toBe(false);
  });
});

// ── isWebTestPurchase ──────────────────────────────────────────────────────

describe('isWebTestPurchase', () => {
  it.each(['rc_billing', 'stripe', 'paddle'])(
    'is true for a %s purchase outside production',
    (store) => {
      expect(isWebTestPurchase({ store, environment: 'sandbox' })).toBe(true);
      expect(isWebTestPurchase({ store, environment: '' })).toBe(true);
    },
  );

  it.each([
    ['rc_billing', 'production'],
    ['paddle', 'production'],
    ['app_store', 'sandbox'],
    ['test_store', 'sandbox'],
  ])('is false for %s in %s', (store, environment) => {
    expect(isWebTestPurchase({ store, environment })).toBe(false);
  });
});

// ── parseRevenueCatEvent ───────────────────────────────────────────────────

describe('parseRevenueCatEvent', () => {
  it('reads the fields of a webhook event and lowercases store values', () => {
    expect(parseRevenueCatEvent(TestFactory.revenueCatWebhookBody())).toEqual({
      id: 'event-1',
      type: 'NON_RENEWING_PURCHASE',
      appUserId: TestFactory.CONTROLLER_UID,
      aliases: [TestFactory.CONTROLLER_UID],
      productId: 'com.avatarstudio.credits.60',
      transactionId: '2000000999',
      store: 'app_store',
      environment: 'production',
    });
  });

  it('keeps only string aliases', () => {
    const body = TestFactory.revenueCatWebhookBody({
      aliases: ['a', 7, null, 'b'],
    });

    expect(parseRevenueCatEvent(body)?.aliases).toEqual(['a', 'b']);
  });

  it.each([
    ['no body', undefined],
    ['no event', { api_version: '1.0' }],
    ['a null event', { event: null }],
    ['an event without a type', { event: { id: 'event-1' } }],
    ['an event without an id', { event: { type: 'TEST' } }],
  ])('returns undefined for %s', (_, body) => {
    expect(parseRevenueCatEvent(body)).toBe(undefined);
  });
});

// ── firebaseUserId ─────────────────────────────────────────────────────────

describe('firebaseUserId', () => {
  const event = (appUserId: string, aliases: string[]): RevenueCatEvent => ({
    id: 'event-1',
    type: 'NON_RENEWING_PURCHASE',
    appUserId,
    aliases,
    productId: 'com.avatarstudio.credits.20',
    transactionId: '1',
    store: 'app_store',
    environment: 'production',
  });

  it('uses the app user ID', () => {
    expect(firebaseUserId(event('firebase-uid', []))).toBe('firebase-uid');
  });

  it('reads the user of a website purchase', () => {
    expect(firebaseUserId(event('firebase-uid:5f0c', []))).toBe('firebase-uid');
  });

  it('skips an anonymous RevenueCat ID for a known alias', () => {
    expect(
      firebaseUserId(
        event('$RCAnonymousID:abc', ['$RCAnonymousID:abc', 'firebase-uid']),
      ),
    ).toBe('firebase-uid');
  });

  it('returns undefined when only anonymous IDs are known', () => {
    expect(
      firebaseUserId(event('$RCAnonymousID:abc', ['$RCAnonymousID:abc'])),
    ).toBe(undefined);
  });
});
