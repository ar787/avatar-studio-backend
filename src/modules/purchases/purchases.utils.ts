import type {
  CreditPurchase,
  GrantSource,
  PurchaseChange,
  PurchaseState,
  RevenueCatEvent,
} from './types.js';

export type PurchaseTransition = {
  state: PurchaseState;
  balanceChange: number;
};

/**
 * Decides how a purchase event changes a purchase and the user's balance.
 * Returns `undefined` when the event changes nothing, such as a second grant
 * of the same transaction. A refund never takes the balance below 0.
 */
export const nextPurchaseState = (
  current: PurchaseState | undefined,
  packCredits: number,
  balance: number,
  change: PurchaseChange,
  source: GrantSource,
): PurchaseTransition | undefined => {
  const granted: PurchaseState = {
    status: 'granted',
    credits: packCredits,
    creditsRevoked: 0,
    grantedBy: source,
  };

  if (change === 'grant') {
    return current ? undefined : { state: granted, balanceChange: packCredits };
  }

  if (change === 'refund') {
    if (!current) {
      return {
        state: { ...granted, status: 'refunded', grantedBy: null },
        balanceChange: 0,
      };
    }
    if (current.status === 'refunded') {
      return undefined;
    }
    const revoked = Math.max(0, Math.min(current.credits, balance));
    return {
      state: { ...current, status: 'refunded', creditsRevoked: revoked },
      balanceChange: revoked > 0 ? -revoked : 0,
    };
  }

  if (!current) {
    return { state: granted, balanceChange: packCredits };
  }
  if (current.status === 'granted') {
    return undefined;
  }
  const restored = current.grantedBy ? current.creditsRevoked : current.credits;
  return {
    state: {
      ...current,
      status: 'granted',
      creditsRevoked: 0,
      grantedBy: current.grantedBy ?? source,
    },
    balanceChange: restored,
  };
};

const TRANSACTION_ID = /^[A-Za-z0-9_][A-Za-z0-9._:-]{0,199}$/;

/**
 * Store transaction IDs become Firestore document IDs, so only a safe set
 * of characters is accepted.
 */
export const isValidTransactionId = (value: unknown): value is string =>
  typeof value === 'string' &&
  TRANSACTION_ID.test(value) &&
  !value.startsWith('__');

const WEB_STORES: ReadonlySet<string> = new Set([
  'rc_billing',
  'stripe',
  'paddle',
]);

/**
 * Whether a purchase was paid with a test card on the website. Anyone who has
 * the sandbox key of the website can make one, unlike an App Store sandbox
 * purchase, which only testers and App Review can make.
 */
export const isWebTestPurchase = ({
  store,
  environment,
}: Pick<CreditPurchase, 'store' | 'environment'>) =>
  WEB_STORES.has(store) && environment !== 'production';

const ANONYMOUS_PREFIX = '$RCAnonymousID:';

/**
 * The Firebase user ID in a RevenueCat customer ID. The website buys each
 * pack as a new customer, `<Firebase user ID>:<random ID>`, because
 * RevenueCat lets one customer buy a Paddle product only once.
 */
export const customerUserId = (customerId: string) =>
  customerId.split(':')[0] ?? '';

/**
 * The Firebase user ID of an event. The app configures RevenueCat with the
 * Firebase user ID, so an anonymous RevenueCat ID only appears when the SDK
 * ran before sign-in; then a known alias is used.
 */
export const firebaseUserId = (event: RevenueCatEvent) =>
  [event.appUserId, ...event.aliases]
    .filter((id) => !id.startsWith(ANONYMOUS_PREFIX))
    .map(customerUserId)
    .find((id) => id !== '');

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/**
 * Reads a RevenueCat webhook body (`{ api_version, event }`). Returns
 * `undefined` when it has no event with an ID and a type.
 */
export const parseRevenueCatEvent = (
  body: unknown,
): RevenueCatEvent | undefined => {
  const event =
    typeof body === 'object' && body !== null && 'event' in body
      ? (body.event as Record<string, unknown> | null)
      : undefined;

  if (typeof event !== 'object' || event === null) {
    return undefined;
  }

  const id = text(event.id);
  const type = text(event.type);
  if (!id || !type) {
    return undefined;
  }

  return {
    id,
    type,
    appUserId: text(event.app_user_id),
    aliases: Array.isArray(event.aliases)
      ? event.aliases.filter((alias) => typeof alias === 'string')
      : [],
    productId: text(event.product_id),
    transactionId: text(event.transaction_id),
    store: text(event.store).toLowerCase(),
    environment: text(event.environment).toLowerCase(),
  };
};
