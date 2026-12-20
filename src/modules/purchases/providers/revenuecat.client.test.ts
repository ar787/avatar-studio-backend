import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';

const mockConfig = vi.hoisted(() => ({
  revenueCatApiKey: 'sk_test',
  revenueCatProjectId: 'proj123',
  revenueCatTimeoutMs: 1000,
}));

vi.mock('@/config/config.js', () => ({ default: mockConfig }));

import { findPurchase } from './revenuecat.client.js';
import { ServiceUnavailableError } from '@/utils/errors/ApiErrors.js';

const fetchMock = vi.fn<typeof fetch>();

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const purchaseItem = (productId: string) => ({
  object: 'purchase',
  id: 'purch_1',
  customer_id: 'firebase-uid',
  original_customer_id: 'firebase-uid',
  product_id: productId,
  status: 'owned',
  store: 'app_store',
  environment: 'sandbox',
  store_purchase_identifier: '2000000123456789',
});

const answer = (purchases: unknown[], storeIdentifier: string) => {
  fetchMock.mockImplementation(async (input) => {
    const url = String(input);
    return url.includes('/products/')
      ? json({ id: 'prod', store_identifier: storeIdentifier })
      : json({ object: 'list', items: purchases, next_page: null });
  });
};

const silence = vi.spyOn(console, 'error').mockImplementation(() => undefined);

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  silence.mockClear();
  mockConfig.revenueCatApiKey = 'sk_test';
  mockConfig.revenueCatProjectId = 'proj123';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('findPurchase', () => {
  it('finds a purchase by store transaction ID with the secret key', async () => {
    answer([purchaseItem('prodA')], 'com.avatarstudio.credits.20');

    await findPurchase('2000000123456789');

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe(
      'https://api.revenuecat.com/v2/projects/proj123/purchases?store_purchase_identifier=2000000123456789',
    );
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer sk_test' });
  });

  it("returns the purchase with its product's store identifier", async () => {
    answer([purchaseItem('prodB')], 'com.avatarstudio.credits.60');

    const purchase = await findPurchase('2000000123456789');

    expect(purchase).toEqual({
      customerId: 'firebase-uid',
      originalCustomerId: 'firebase-uid',
      productId: 'com.avatarstudio.credits.60',
      status: 'owned',
      store: 'app_store',
      environment: 'sandbox',
    });
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(
      'https://api.revenuecat.com/v2/projects/proj123/products/prodB',
    );
  });

  it('looks each product up only once', async () => {
    answer([purchaseItem('prodC')], 'com.avatarstudio.credits.150');

    await findPurchase('1');
    await findPurchase('2');

    const productCalls = fetchMock.mock.calls.filter(([url]) =>
      String(url).includes('/products/'),
    );
    expect(productCalls).toHaveLength(1);
  });

  it('returns undefined when RevenueCat has no such purchase', async () => {
    answer([], 'unused');

    await expect(findPurchase('2000000123456789')).resolves.toBeUndefined();
  });

  it('returns an empty product ID when the product is gone', async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).includes('/products/')
        ? json({}, 404)
        : json({ items: [purchaseItem('prodGone')] }),
    );

    const purchase = await findPurchase('2000000123456789');

    expect(purchase?.productId).toBe('');
  });

  it('throws ServiceUnavailableError when RevenueCat answers with an error', async () => {
    fetchMock.mockResolvedValue(json({ message: 'down' }, 500));

    await expect(findPurchase('1')).rejects.toThrow(ServiceUnavailableError);
  });

  it('throws ServiceUnavailableError when RevenueCat cannot be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    await expect(findPurchase('1')).rejects.toThrow(ServiceUnavailableError);
  });

  it('throws ServiceUnavailableError without calling out when not configured', async () => {
    mockConfig.revenueCatApiKey = '';

    await expect(findPurchase('1')).rejects.toThrow(ServiceUnavailableError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
