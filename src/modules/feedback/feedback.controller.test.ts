import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { errorHandler } from '@/middlewares/error.middleware.js';
import { TestFactory } from '@/test/factories.js';
import {
  BadRequestError,
  TooManyRequestsError,
  UnauthorizedError,
} from '@/utils/errors/ApiErrors.js';
import { HttpStatusCode } from '@/utils/httpStatusCodes.js';

const mockCreateFeedback = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<unknown>>(),
);
const mockVerifyAppCheck = vi.hoisted(() =>
  vi.fn<
    (req: unknown, res: unknown, next: (error?: unknown) => void) => void
  >(),
);

vi.mock('./service/feedback.service.js', () => ({
  createFeedback: mockCreateFeedback,
}));
vi.mock('@/middlewares/verifyAuthToken.middleware.js');
vi.mock('@/middlewares/verifyAppCheck.middleware.js', () => ({
  verifyAppCheckHandler: mockVerifyAppCheck,
}));

import feedbackRoutes from './feedback.routes.js';

const app = express();
app.use(express.json());
app.use('/api/v1/feedback', feedbackRoutes);
app.use(errorHandler);

const BODY = { topic: 'idea', message: 'Add a dark frame.' };
const send = () =>
  request(app).post('/api/v1/feedback').set(TestFactory.AUTH_HEADER).send(BODY);

beforeEach(() => {
  vi.resetAllMocks();
  mockVerifyAppCheck.mockImplementation((_, __, next) => next());
});

describe('POST /api/v1/feedback', () => {
  it('responds 201 with the feedback ID', async () => {
    mockCreateFeedback.mockResolvedValue({ feedbackId: 'feedback-1' });

    const res = await send();

    expect(res.status).toBe(HttpStatusCode.CREATED);
    expect(res.body).toEqual({
      success: true,
      data: { feedbackId: 'feedback-1' },
    });
    expect(mockCreateFeedback).toHaveBeenCalledExactlyOnceWith(
      TestFactory.CONTROLLER_UID,
      BODY,
    );
  });

  it('responds 401 when no user is authenticated', async () => {
    const res = await request(app).post('/api/v1/feedback').send(BODY);

    expect(res.status).toBe(HttpStatusCode.UNAUTHORIZED);
    expect(mockCreateFeedback).not.toHaveBeenCalled();
  });

  it('responds 401 when App Check refuses the request', async () => {
    mockVerifyAppCheck.mockImplementation((_, __, next) =>
      next(new UnauthorizedError('Invalid App Check token')),
    );

    const res = await send();

    expect(res.status).toBe(HttpStatusCode.UNAUTHORIZED);
    expect(mockCreateFeedback).not.toHaveBeenCalled();
  });

  it.each([
    [new BadRequestError('message is required'), 400],
    [new TooManyRequestsError('limit'), 429],
  ])('passes on the error %s', async (error, status) => {
    mockCreateFeedback.mockRejectedValue(error);

    const res = await send();

    expect(res.status).toBe(status);
    expect(res.body.message).toBe(error.message);
  });
});
