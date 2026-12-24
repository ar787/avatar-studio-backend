import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const service = vi.hoisted(() => ({
  getSettings: vi.fn(),
  createArtwork: vi.fn(),
  getArtworks: vi.fn(),
  getArtwork: vi.fn(),
  reportArtwork: vi.fn(),
}));
const mockRunArtworkJob = vi.hoisted(() => vi.fn());
const mockAppCheck = vi.hoisted(() => vi.fn());
const mockTaskToken = vi.hoisted(() => vi.fn());

vi.mock('./service/artworks.service.js', () => service);
vi.mock('./service/artwork-job.service.js', () => ({
  runArtworkJob: mockRunArtworkJob,
}));
vi.mock('@/middlewares/verifyAuthToken.middleware.js');
vi.mock('@/middlewares/verifyAppCheck.middleware.js', () => ({
  verifyAppCheckHandler: mockAppCheck,
}));
vi.mock('@/middlewares/verifyTaskToken.middleware.js', () => ({
  verifyTaskTokenHandler: mockTaskToken,
}));

import { errorHandler } from '@/middlewares/error.middleware.js';
import { TestFactory } from '@/test/factories.js';
import {
  ContentPolicyError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '@/utils/errors/ApiErrors.js';
import { artworkJobsRouter, artworksRouter } from './artworks.routes.js';

const app = express();
app.use(express.json());
app.use('/api/v1/artworks', artworksRouter);
app.use('/api/v1/internal/artworks', artworkJobsRouter);
app.use(errorHandler);

const UID = TestFactory.CONTROLLER_UID;
const AUTH = TestFactory.AUTH_HEADER;
const pass = (_: unknown, __: unknown, next: () => void) => next();

beforeEach(() => {
  vi.resetAllMocks();
  mockAppCheck.mockImplementation(pass);
  mockTaskToken.mockImplementation(pass);
});

describe('GET /artworks/settings', () => {
  it('answers without a sign-in', async () => {
    service.getSettings.mockReturnValue({ price: 6 });

    const res = await request(app).get('/api/v1/artworks/settings');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { price: 6 } });
  });
});

describe('the endpoints of a user', () => {
  it.each([
    ['post', '/api/v1/artworks'],
    ['get', '/api/v1/artworks/library'],
    ['get', '/api/v1/artworks/library/art-1'],
    ['post', '/api/v1/artworks/library/art-1/report'],
  ] as const)('refuse %s %s without a sign-in', async (method, url) => {
    const res = await request(app)[method](url);

    expect(res.status).toBe(401);
  });
});

describe('POST /artworks', () => {
  const BODY = { prompt: 'Smoke rises.', style: 'neon', avatarId: 'av-1' };

  it('answers 202 with the queued artwork', async () => {
    const data = { artwork: { id: 'art-1' }, remainingCredits: 4 };
    service.createArtwork.mockResolvedValue(data);

    const res = await request(app)
      .post('/api/v1/artworks')
      .set(AUTH)
      .send(BODY);

    expect(res.status).toBe(202);
    expect(res.body).toEqual({ success: true, data });
    expect(service.createArtwork).toHaveBeenCalledWith(UID, BODY);
  });

  it('checks App Check first', async () => {
    mockAppCheck.mockImplementation((_, __, next) =>
      next(new UnauthorizedError('Missing App Check token')),
    );

    const res = await request(app)
      .post('/api/v1/artworks')
      .set(AUTH)
      .send(BODY);

    expect(res.status).toBe(401);
    expect(service.createArtwork).not.toHaveBeenCalled();
  });

  it.each([
    [403, new ForbiddenError('Insufficient credits.')],
    [422, new ContentPolicyError('Blocked')],
  ])('answers %i when the service refuses', async (status, error) => {
    service.createArtwork.mockRejectedValue(error);

    const res = await request(app).post('/api/v1/artworks').set(AUTH);

    expect(res.status).toBe(status);
    expect(res.body).toMatchObject({ success: false, message: error.message });
  });
});

describe('GET /artworks/library', () => {
  it('answers with the artworks of the user', async () => {
    service.getArtworks.mockResolvedValue([{ id: 'art-1' }]);

    const res = await request(app).get('/api/v1/artworks/library').set(AUTH);

    expect(res.body).toEqual({ success: true, data: [{ id: 'art-1' }] });
    expect(service.getArtworks).toHaveBeenCalledWith(UID);
  });

  it('answers with one artwork', async () => {
    service.getArtwork.mockResolvedValue({ id: 'art-1', status: 'making' });

    const res = await request(app)
      .get('/api/v1/artworks/library/art-1')
      .set(AUTH);

    expect(res.body.data).toEqual({ id: 'art-1', status: 'making' });
    expect(service.getArtwork).toHaveBeenCalledWith(UID, 'art-1');
  });

  it('answers 404 for an unknown artwork', async () => {
    service.getArtwork.mockRejectedValue(new NotFoundError('not found'));

    const res = await request(app)
      .get('/api/v1/artworks/library/art-2')
      .set(AUTH);

    expect(res.status).toBe(404);
  });
});

describe('POST /artworks/library/:artworkId/report', () => {
  it('files a report', async () => {
    service.reportArtwork.mockResolvedValue({ reportId: 'rep-1' });

    const res = await request(app)
      .post('/api/v1/artworks/library/art-1/report')
      .set(AUTH)
      .send({ reason: 'other', note: 'Looks like a known character' });

    expect(res.status).toBe(201);
    expect(res.body.data).toEqual({ reportId: 'rep-1' });
    expect(service.reportArtwork).toHaveBeenCalledWith(
      UID,
      'art-1',
      'other',
      'Looks like a known character',
    );
  });
});

describe('POST /internal/artworks/run', () => {
  const URL = '/api/v1/internal/artworks/run';
  const JOB = { userId: 'user-1', artworkId: 'art-1' };

  it('runs the job from the body of the task', async () => {
    const res = await request(app).post(URL).send({ data: JOB });

    expect(res.status).toBe(200);
    expect(mockRunArtworkJob).toHaveBeenCalledWith(JOB);
  });

  it('refuses a caller that is not Cloud Tasks', async () => {
    mockTaskToken.mockImplementation((_, __, next) =>
      next(new UnauthorizedError('Invalid task token')),
    );

    const res = await request(app).post(URL).set(AUTH).send({ data: JOB });

    expect(res.status).toBe(401);
    expect(mockRunArtworkJob).not.toHaveBeenCalled();
  });

  it.each([
    [undefined],
    [{ data: { userId: 'user-1' } }],
    [{ data: { userId: 'a/b', artworkId: 'art-1' } }],
  ])('refuses the body %j', async (body) => {
    const res = await request(app).post(URL).send(body);

    expect(res.status).toBe(400);
    expect(mockRunArtworkJob).not.toHaveBeenCalled();
  });

  it('answers 500 when the job could not be saved', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mockRunArtworkJob.mockRejectedValue(new Error('no database'));

    const res = await request(app).post(URL).send({ data: JOB });

    expect(res.status).toBe(500);
  });
});
