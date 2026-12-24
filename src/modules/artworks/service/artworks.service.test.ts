/**
 * Integration tests — requires `firebase emulators:start --only firestore,storage`
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockStartArtworkJob = vi.hoisted(() => vi.fn());
vi.mock('./artwork-queue.service.js', () => ({
  startArtworkJob: mockStartArtworkJob,
}));

import config from '@/config/config.js';
import { bucket, db } from '@/config/firebase.js';
import { addImageToLibrary } from '@/modules/avatars/avatars.repository.js';
import { TestFactory } from '@/test/factories.js';
import {
  BadRequestError,
  ContentPolicyError,
  NotFoundError,
  ServiceUnavailableError,
} from '@/utils/errors/ApiErrors.js';
import * as artworksRepo from '../artworks.repository.js';
import type { Artwork } from '../types.js';
import { STALE_AFTER_MS } from './artwork-state.service.js';
import {
  createArtwork,
  getArtwork,
  getArtworks,
  getSettings,
  reportArtwork,
} from './artworks.service.js';

const USER_ID = 'test-artworks-service-user';
const INPUT = { prompt: '  A camp.  Smoke rises. ', style: 'pixel' };

const userRef = db.collection('users').doc(USER_ID);
const credits = async () => (await userRef.get()).data()?.credits;

const save = (overrides: Partial<Artwork>) => {
  const artwork = TestFactory.artwork(overrides);
  return artworksRepo.changeArtwork(USER_ID, artwork.id, () => ({ artwork }));
};

const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

beforeEach(async () => {
  vi.clearAllMocks();
  mockStartArtworkJob.mockResolvedValue(undefined);
  config.artworkJobs = 'tasks';
  await userRef.set({ credits: 20 });
});
afterEach(() => db.recursiveDelete(userRef));

describe('getSettings', () => {
  it('gives the price and the limits to the app', () => {
    expect(getSettings()).toEqual({
      isCreateAvailable: true,
      price: 6,
      promptMaxLength: 300,
      styles: ['oilPainting', 'anime', 'toon', 'pixel', 'darkFantasy', 'neon'],
    });
  });

  it('tells the app when new artworks are off', () => {
    config.artworkJobs = 'off';

    expect(getSettings().isCreateAvailable).toBe(false);
  });
});

describe('createArtwork', () => {
  it('starts the job and answers with the queued artwork', async () => {
    const { artwork, remainingCredits } = await createArtwork(USER_ID, INPUT);

    expect(remainingCredits).toBe(14);
    expect(artwork).toEqual({
      id: expect.any(String),
      status: 'queued',
      prompt: 'A camp. Smoke rises.',
      style: 'pixel',
      avatarId: null,
      price: 6,
      failure: null,
      aiGenerated: true,
      createdAt: expect.any(Date),
      media: null,
    });
    expect(mockStartArtworkJob).toHaveBeenCalledExactlyOnceWith({
      userId: USER_ID,
      artworkId: artwork.id,
    });
  });

  it('accepts an avatar of the user', async () => {
    const avatarId = await addImageToLibrary(
      USER_ID,
      TestFactory.generatedImage(USER_ID),
    );

    const { artwork } = await createArtwork(USER_ID, { ...INPUT, avatarId });

    expect(artwork.avatarId).toBe(avatarId);
  });

  it.each([
    ['a blocked description', { prompt: 'Geralt in rain' }, ContentPolicyError],
    ['a long description', { prompt: 'a'.repeat(301) }, BadRequestError],
    ['no description', { prompt: undefined }, BadRequestError],
    ['an unknown style', { style: 'soviet' }, BadRequestError],
    ['a bad avatar id', { avatarId: 'a/b' }, BadRequestError],
    ['an avatar of nobody', { avatarId: 'missing' }, NotFoundError],
  ])('refuses %s and takes no credits', async (_, input, error) => {
    await expect(
      createArtwork(USER_ID, { ...INPUT, ...input }),
    ).rejects.toThrow(error);
    expect(await credits()).toBe(20);
    expect(await getArtworks(USER_ID)).toEqual([]);
    expect(mockStartArtworkJob).not.toHaveBeenCalled();
  });

  it('gives the credits back when the job does not start', async () => {
    mockStartArtworkJob.mockRejectedValue(new Error('queue not found'));

    const error = await createArtwork(USER_ID, INPUT).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect((error as Error).message).not.toContain('queue');
    expect(logged).toHaveBeenCalledTimes(1);
    expect(await credits()).toBe(20);
    expect(await getArtworks(USER_ID)).toEqual([
      expect.objectContaining({ status: 'failed', failure: 'unavailable' }),
    ]);
  });

  it('takes no credits when new artworks are off', async () => {
    config.artworkJobs = 'off';

    await expect(createArtwork(USER_ID, INPUT)).rejects.toThrow(
      ServiceUnavailableError,
    );
    expect(await credits()).toBe(20);
  });
});

describe('getArtworks and getArtwork', () => {
  it('give the newest artwork first, with only the data for the app', async () => {
    const media = TestFactory.artworkMedia();
    await save({ id: 'old', createdAt: new Date(1000) });
    await save({
      id: 'new',
      status: 'ready',
      media,
      createdAt: new Date(2000),
    });

    const artworks = await getArtworks(USER_ID);

    expect(artworks.map(({ id }) => id)).toEqual(['new', 'old']);
    expect(artworks[0]?.media).toEqual({
      previewUrl: media.preview.url,
      posterUrl: media.poster.url,
      pieces: [
        expect.objectContaining({ id: 'main', width: 506, height: 800 }),
        expect.objectContaining({ id: 'side', width: 100, height: 800 }),
        expect.objectContaining({ id: 'featured', width: 630, height: 945 }),
      ],
    });
    expect(JSON.stringify(artworks)).not.toContain('source');
    expect(JSON.stringify(artworks)).not.toContain('path');
    expect(await getArtwork(USER_ID, 'new')).toEqual(artworks[0]);
  });

  it('give the credits back for an artwork whose job is gone', async () => {
    const updatedAt = new Date(Date.now() - STALE_AFTER_MS - 1000);
    await save({ id: 'gone', status: 'making', updatedAt });

    expect(await getArtwork(USER_ID, 'gone')).toMatchObject({
      status: 'failed',
      failure: 'unavailable',
    });
    await getArtworks(USER_ID);
    expect(await credits()).toBe(26);
  });

  it('refuse an artwork that is not in the library of the user', async () => {
    await expect(getArtwork(USER_ID, 'missing')).rejects.toThrow(NotFoundError);
    await expect(getArtwork(USER_ID, 'a/b')).rejects.toThrow(BadRequestError);
  });
});

describe('reportArtwork', () => {
  const readReport = async (id: string) => {
    const ref = db.collection('reports').doc(id);
    const data = (await ref.get()).data();
    await ref.delete();
    return data;
  };

  it('saves the report with a copy of the first frame', async () => {
    const media = TestFactory.artworkMedia();
    media.poster.path = `users/${USER_ID}/artworks/art-1/poster.jpg`;
    await bucket.file(media.poster.path).save(Buffer.from('poster'));
    await save({ status: 'ready', media });

    const { reportId } = await reportArtwork(
      USER_ID,
      'art-1',
      'other',
      ' Looks like a known character ',
    );

    const copy = bucket.file(`reports/${reportId}.jpg`);
    expect((await copy.download())[0].toString()).toBe('poster');
    await bucket.deleteFiles({ prefix: `users/${USER_ID}/` });
    await copy.delete();
    expect(await readReport(reportId)).toMatchObject({
      userId: USER_ID,
      artworkId: 'art-1',
      reason: 'other',
      note: 'Looks like a known character',
      imagePath: copy.name,
      status: 'open',
    });
    expect(await artworksRepo.getArtwork(USER_ID, 'art-1')).toMatchObject({
      reported: true,
    });
  });

  it('saves the report also when the frame is gone', async () => {
    await save({ status: 'ready', media: TestFactory.artworkMedia() });

    const { reportId } = await reportArtwork(USER_ID, 'art-1', 'other', null);

    expect(await readReport(reportId)).toMatchObject({ imagePath: null });
  });

  it('refuses an artwork that is not ready, and a bad reason', async () => {
    await save({ status: 'making' });

    await expect(
      reportArtwork(USER_ID, 'art-1', 'other', undefined),
    ).rejects.toThrow('Only an artwork that is ready');
    await expect(
      reportArtwork(USER_ID, 'art-1', 'boring', undefined),
    ).rejects.toThrow('reason must be one of');
  });
});
