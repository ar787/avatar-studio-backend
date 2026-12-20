import { vi, describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { HttpStatusCode } from '@/utils/httpStatusCodes.js';
import { TestFactory } from '@/test/factories.js';

// ── mocks ──────────────────────────────────────────────────────────────────

const mockConfig = vi.hoisted(() => ({
  revenueCatWebhookAuth: 'Bearer webhook-secret',
}));
const mockSyncPurchase = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<unknown>>(),
);
const mockHandleRevenueCatEvent = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<void>>(),
);

vi.mock('@/config/config.js', () => ({ default: mockConfig }));
vi.mock('./service/purchases.service.js', () => ({
  syncPurchase: mockSyncPurchase,
  handleRevenueCatEvent: mockHandleRevenueCatEvent,
}));

// Uses the shared strict mock from src/middlewares/__mocks__/:
// missing x-test-uid → 401; present → sets req.user and calls next().
vi.mock('@/middlewares/verifyAuthToken.middleware.js');

import { purchasesRouter, webhooksRouter } from './purchases.routes.js';
import { errorHandler } from '@/middlewares/error.middleware.js';
import { NotFoundError } from '@/utils/errors/ApiErrors.js';

// ── test app ───────────────────────────────────────────────────────────────

const app = express();
app.use(express.json());
app.use('/api/v1/purchases', purchasesRouter);
app.use('/api/v1/webhooks', webhooksRouter);
app.use(errorHandler);

const AUTH = TestFactory.AUTH_HEADER;
const WEBHOOK_AUTH = { Authorization: 'Bearer webhook-secret' };

beforeEach(() => vi.clearAllMocks());

// ── POST /purchases/sync ───────────────────────────────────────────────────

describe('POST /api/v1/purchases/sync', () => {
  it('responds 401 when no user is authenticated', async () => {
    const res = await request(app)
      .post('/api/v1/purchases/sync')
      .send({ transactionId: '2000000123456789' });

    expect(res.status).toBe(HttpStatusCode.UNAUTHORIZED);
    expect(mockSyncPurchase).not.toHaveBeenCalled();
  });

  it('responds 200 with the new balance', async () => {
    mockSyncPurchase.mockResolvedValue({ credits: 65, granted: true });

    const res = await request(app)
      .post('/api/v1/purchases/sync')
      .set(AUTH)
      .send({ transactionId: '2000000123456789' });

    expect(res.status).toBe(HttpStatusCode.OK);
    expect(res.body).toEqual({
      success: true,
      data: { credits: 65, granted: true },
    });
    expect(mockSyncPurchase).toHaveBeenCalledWith(
      TestFactory.CONTROLLER_UID,
      '2000000123456789',
    );
  });

  it.each([
    ['no transactionId', {}],
    ['a numeric transactionId', { transactionId: 2000000123456789 }],
    ['a transactionId with a slash', { transactionId: 'a/b' }],
  ])('responds 400 for %s', async (_, body) => {
    const res = await request(app)
      .post('/api/v1/purchases/sync')
      .set(AUTH)
      .send(body);

    expect(res.status).toBe(HttpStatusCode.BAD_REQUEST);
    expect(mockSyncPurchase).not.toHaveBeenCalled();
  });

  it('responds 404 while RevenueCat does not know the purchase', async () => {
    mockSyncPurchase.mockRejectedValue(
      new NotFoundError('Purchase not found yet. Try again shortly.'),
    );

    const res = await request(app)
      .post('/api/v1/purchases/sync')
      .set(AUTH)
      .send({ transactionId: '2000000123456789' });

    expect(res.status).toBe(HttpStatusCode.NOT_FOUND);
  });
});

// ── POST /webhooks/revenuecat ──────────────────────────────────────────────

describe('POST /api/v1/webhooks/revenuecat', () => {
  beforeEach(() => {
    mockConfig.revenueCatWebhookAuth = 'Bearer webhook-secret';
    mockHandleRevenueCatEvent.mockResolvedValue(undefined);
  });

  it('applies an event sent with the shared secret', async () => {
    const res = await request(app)
      .post('/api/v1/webhooks/revenuecat')
      .set(WEBHOOK_AUTH)
      .send(TestFactory.revenueCatWebhookBody());

    expect(res.status).toBe(HttpStatusCode.OK);
    expect(mockHandleRevenueCatEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'event-1',
        type: 'NON_RENEWING_PURCHASE',
        transactionId: '2000000999',
      }),
    );
  });

  it.each([
    ['without an Authorization header', {}],
    ['with the wrong secret', { Authorization: 'Bearer guess' }],
  ])('responds 401 %s', async (_, headers) => {
    const res = await request(app)
      .post('/api/v1/webhooks/revenuecat')
      .set(headers)
      .send(TestFactory.revenueCatWebhookBody());

    expect(res.status).toBe(HttpStatusCode.UNAUTHORIZED);
    expect(mockHandleRevenueCatEvent).not.toHaveBeenCalled();
  });

  it('refuses every webhook when no secret is configured', async () => {
    mockConfig.revenueCatWebhookAuth = '';

    const res = await request(app)
      .post('/api/v1/webhooks/revenuecat')
      .set({ Authorization: '' })
      .send(TestFactory.revenueCatWebhookBody());

    expect(res.status).toBe(HttpStatusCode.UNAUTHORIZED);
    expect(mockHandleRevenueCatEvent).not.toHaveBeenCalled();
  });

  it('responds 400 for a body without an event', async () => {
    const res = await request(app)
      .post('/api/v1/webhooks/revenuecat')
      .set(WEBHOOK_AUTH)
      .send({ api_version: '1.0' });

    expect(res.status).toBe(HttpStatusCode.BAD_REQUEST);
  });

  it('responds 500 when the event cannot be applied, so RevenueCat retries', async () => {
    mockHandleRevenueCatEvent.mockRejectedValue(new Error('Firestore down'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const res = await request(app)
      .post('/api/v1/webhooks/revenuecat')
      .set(WEBHOOK_AUTH)
      .send(TestFactory.revenueCatWebhookBody());

    expect(res.status).toBe(HttpStatusCode.INTERNAL_SERVER_ERROR);
  });
});
