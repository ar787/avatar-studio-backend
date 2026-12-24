/**
 * Integration tests — requires `firebase emulators:start --only firestore,storage`
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { db } from '@/config/firebase.js';
import config from '@/config/config.js';
import { TestFactory } from '@/test/factories.js';
import {
  ForbiddenError,
  NotFoundError,
  TooManyRequestsError,
} from '@/utils/errors/ApiErrors.js';
import * as artworksRepo from '../artworks.repository.js';
import type { Artwork } from '../types.js';
import {
  failArtwork,
  finishArtwork,
  orderArtwork,
  settleArtwork,
  STALE_AFTER_MS,
  startArtwork,
} from './artwork-state.service.js';

const USER_ID = 'test-artwork-state-user';
const REQUEST = {
  prompt: 'A camp. Smoke rises.',
  style: 'pixel',
  avatarId: null,
} as const;

const userRef = db.collection('users').doc(USER_ID);
const readUser = async () => (await userRef.get()).data();
const today = () => new Date().toISOString().slice(0, 10);

const order = async () => (await orderArtwork(USER_ID, REQUEST)).artwork;
const jobOf = ({ id }: Artwork) => ({ userId: USER_ID, artworkId: id });
const read = (id: string) => artworksRepo.getArtwork(USER_ID, id);

/** Saves an artwork that had no change for longer than allowed. */
const makeStale = async (artwork: Artwork, status: Artwork['status']) => {
  const stale = {
    ...artwork,
    status,
    updatedAt: new Date(Date.now() - STALE_AFTER_MS - 1000),
  };
  await artworksRepo.changeArtwork(USER_ID, artwork.id, () => ({
    artwork: stale,
  }));
  return stale;
};

beforeEach(async () => {
  await userRef.set({ credits: 20 });
});
afterEach(() => db.recursiveDelete(userRef));

describe('orderArtwork', () => {
  it('takes 6 credits and one daily slot, and saves the artwork', async () => {
    const { artwork, remainingCredits } = await orderArtwork(USER_ID, REQUEST);

    expect(remainingCredits).toBe(14);
    expect(await readUser()).toEqual({
      credits: 14,
      dailyDate: today(),
      dailyCount: 1,
    });
    expect(artwork).toMatchObject({ ...REQUEST, status: 'queued', price: 6 });
    expect(await read(artwork.id)).toEqual(artwork);
  });

  it('saves nothing when the credits are not sufficient', async () => {
    await userRef.set({ credits: 5 });

    await expect(orderArtwork(USER_ID, REQUEST)).rejects.toThrow(
      ForbiddenError,
    );
    expect(await artworksRepo.listArtworks(USER_ID)).toEqual([]);
    expect(await readUser()).toEqual({ credits: 5 });
  });

  it('uses the daily limit', async () => {
    await userRef.set({
      credits: 20,
      dailyDate: today(),
      dailyCount: config.dailyGenerationLimit,
    });

    await expect(orderArtwork(USER_ID, REQUEST)).rejects.toThrow(
      TooManyRequestsError,
    );
  });

  it('refuses a user without a profile', async () => {
    await userRef.delete();

    await expect(orderArtwork(USER_ID, REQUEST)).rejects.toThrow(NotFoundError);
  });
});

describe('startArtwork', () => {
  it('starts a queued artwork one time only', async () => {
    const job = jobOf(await order());

    const results = await Promise.all([startArtwork(job), startArtwork(job)]);

    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await read(job.artworkId)).toMatchObject({ status: 'making' });
  });

  it('does not start an artwork that failed or does not exist', async () => {
    const job = jobOf(await order());
    await failArtwork(job, 'error');

    expect(await startArtwork(job)).toBeUndefined();
    expect(
      await startArtwork({ userId: USER_ID, artworkId: 'missing' }),
    ).toBeUndefined();
  });
});

describe('finishArtwork', () => {
  const media = TestFactory.artworkMedia();

  it('saves the files and keeps the credits', async () => {
    const job = jobOf(await order());
    await startArtwork(job);

    await finishArtwork(job, media);

    expect(await read(job.artworkId)).toMatchObject({ status: 'ready', media });
    expect(await readUser()).toMatchObject({ credits: 14 });
  });

  it('does not change an artwork that already failed', async () => {
    const job = jobOf(await order());
    await startArtwork(job);
    await failArtwork(job, 'unavailable');

    await finishArtwork(job, media);

    expect(await read(job.artworkId)).toMatchObject({
      status: 'failed',
      media: null,
    });
  });
});

describe('failArtwork', () => {
  it('gives the credits and the daily slot back', async () => {
    const job = jobOf(await order());

    await failArtwork(job, 'unavailable');

    expect(await read(job.artworkId)).toMatchObject({
      status: 'failed',
      failure: 'unavailable',
    });
    expect(await readUser()).toMatchObject({ credits: 20, dailyCount: 0 });
  });

  it('keeps the daily slot of a blocked artwork', async () => {
    await failArtwork(jobOf(await order()), 'blocked');

    expect(await readUser()).toMatchObject({ credits: 20, dailyCount: 1 });
  });

  it('gives the credits back one time only', async () => {
    const job = jobOf(await order());

    await Promise.all([failArtwork(job, 'error'), failArtwork(job, 'error')]);

    expect(await readUser()).toMatchObject({ credits: 20 });
  });

  it('gives back the price that the user paid', async () => {
    const artwork = await order();
    await artworksRepo.changeArtwork(USER_ID, artwork.id, () => ({
      artwork: { ...artwork, price: 4 },
    }));

    await failArtwork(jobOf(artwork), 'error');

    expect(await readUser()).toMatchObject({ credits: 18 });
  });

  it('does not give credits back for an artwork that is ready', async () => {
    const job = jobOf(await order());
    await startArtwork(job);
    await finishArtwork(job, TestFactory.artworkMedia());

    await failArtwork(job, 'error');

    expect(await read(job.artworkId)).toMatchObject({ status: 'ready' });
    expect(await readUser()).toMatchObject({ credits: 14 });
  });
});

describe('settleArtwork', () => {
  it.each(['queued', 'making'] as const)(
    'fails an artwork that is %s for too long and gives the credits back',
    async (status) => {
      const stale = await makeStale(await order(), status);

      const [first, second] = await Promise.all([
        settleArtwork(USER_ID, stale),
        settleArtwork(USER_ID, stale),
      ]);

      expect(first).toMatchObject({ status: 'failed', failure: 'unavailable' });
      expect(second).toMatchObject({ status: 'failed' });
      expect(await readUser()).toMatchObject({ credits: 20 });
    },
  );

  it('does not change an artwork that finished in the meantime', async () => {
    const artwork = await order();
    const stale = await makeStale(artwork, 'making');
    await finishArtwork(jobOf(artwork), TestFactory.artworkMedia());

    expect(await settleArtwork(USER_ID, stale)).toMatchObject({
      status: 'ready',
    });
    expect(await readUser()).toMatchObject({ credits: 14 });
  });

  it('does not change an artwork that is new or done', async () => {
    const artwork = await order();
    const done = await makeStale(artwork, 'failed');

    expect(await settleArtwork(USER_ID, artwork)).toBe(artwork);
    expect(await settleArtwork(USER_ID, done)).toBe(done);
    expect(await readUser()).toMatchObject({ credits: 14 });
  });
});
