import config from '@/config/config.js';
import { ServiceUnavailableError } from '@/utils/errors/ApiErrors.js';

const API_URL = 'https://api.revenuecat.com/v2';

/** A purchase as RevenueCat's API v2 reports it, with its store product ID. */
export type RevenueCatPurchase = {
  customerId: string;
  originalCustomerId: string;
  productId: string;
  status: string;
  store: string;
  environment: string;
};

type PurchaseItem = {
  customer_id?: unknown;
  original_customer_id?: unknown;
  product_id?: unknown;
  status?: unknown;
  store?: unknown;
  environment?: unknown;
};

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** Store product IDs by RevenueCat product ID. They never change. */
const storeProductIds = new Map<string, string>();

const get = async <T>(path: string): Promise<T | undefined> => {
  if (!config.revenueCatApiKey || !config.revenueCatProjectId) {
    throw new ServiceUnavailableError('Purchases are not configured.');
  }

  const url = `${API_URL}/projects/${encodeURIComponent(config.revenueCatProjectId)}${path}`;
  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${config.revenueCatApiKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(config.revenueCatTimeoutMs),
    });
  } catch {
    throw new ServiceUnavailableError('RevenueCat could not be reached.');
  }

  if (response.status === 404) {
    return undefined;
  }
  if (!response.ok) {
    // eslint-disable-next-line no-console
    console.error(`[revenuecat] GET ${path} answered ${response.status}`);
    throw new ServiceUnavailableError('RevenueCat returned an error.');
  }

  return (await response.json()) as T;
};

const storeProductId = async (productId: string) => {
  const cached = storeProductIds.get(productId);
  if (cached) {
    return cached;
  }

  const product = await get<{ store_identifier?: unknown }>(
    `/products/${encodeURIComponent(productId)}`,
  );
  const storeIdentifier = text(product?.store_identifier);
  if (storeIdentifier) {
    storeProductIds.set(productId, storeIdentifier);
  }
  return storeIdentifier;
};

/**
 * Finds a purchase by the store's transaction ID, such as an App Store
 * transaction ID. Returns `undefined` when RevenueCat has no such purchase.
 */
export const findPurchase = async (
  storeTransactionId: string,
): Promise<RevenueCatPurchase | undefined> => {
  const list = await get<{ items?: unknown }>(
    `/purchases?store_purchase_identifier=${encodeURIComponent(storeTransactionId)}`,
  );
  const items = Array.isArray(list?.items) ? list.items : [];
  const item = items[0] as PurchaseItem | undefined;
  const revenueCatProductId = text(item?.product_id);

  if (!item || !revenueCatProductId) {
    return undefined;
  }

  return {
    customerId: text(item.customer_id),
    originalCustomerId: text(item.original_customer_id),
    productId: await storeProductId(revenueCatProductId),
    status: text(item.status),
    store: text(item.store),
    environment: text(item.environment),
  };
};
