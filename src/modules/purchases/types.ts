export type PurchaseChange = 'grant' | 'refund' | 'reverse-refund';

export type GrantSource = 'sync' | 'webhook';

export type PurchaseStatus = 'granted' | 'refunded';

/** A store transaction for a credit pack, as RevenueCat reported it. */
export type CreditPurchase = {
  transactionId: string;
  uid: string;
  productId: string;
  credits: number;
  store: string;
  environment: string;
};

/** The parts of `purchases/{transactionId}` that decide the next change. */
export type PurchaseState = {
  status: PurchaseStatus;
  credits: number;
  creditsRevoked: number;
  grantedBy: GrantSource | null;
};

export type PurchaseOutcome = {
  credits: number;
  changed: boolean;
};

export type SyncResult = {
  credits: number;
  granted: boolean;
};

/** The fields of a RevenueCat webhook event that this backend reads. */
export type RevenueCatEvent = {
  id: string;
  type: string;
  appUserId: string;
  aliases: string[];
  productId: string;
  transactionId: string;
  store: string;
  environment: string;
};
