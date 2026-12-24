/**
 * Integration tests — requires `firebase emulators:start --only firestore,storage`
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockGenerateImage = vi.hoisted(() => vi.fn());
const mockGenerateLoop = vi.hoisted(() => vi.fn());
const mockMakeArtworkFiles = vi.hoisted(() => vi.fn());

vi.mock('@/modules/avatars/providers/gemini.provider.js', () => ({
  generateImage: mockGenerateImage,
}));
vi.mock('../providers/omni.provider.js', () => ({
  generateLoop: mockGenerateLoop,
}));
vi.mock('../media/artwork-files.js', () => ({
  makeArtworkFiles: mockMakeArtworkFiles,
}));

import config from '@/config/config.js';
import { bucket, db } from '@/config/firebase.js';
import { addImageToLibrary } from '@/modules/avatars/avatars.repository.js';
import { TestFactory } from '@/test/factories.js';
import {
  ContentPolicyError,
  ServiceUnavailableError,
} from '@/utils/errors/ApiErrors.js';
import * as artworksRepo from '../artworks.repository.js';
import { runArtworkJob } from './artwork-job.service.js';
import { failArtwork, orderArtwork } from './artwork-state.service.js';

const USER_ID = 'test-artwork-job-user';
const PICTURE = { bytes: Buffer.from('picture'), mimeType: 'image/jpeg' };
const VIDEO = Buffer.from('source video');
const FILES = {
  preview: Buffer.from('preview'),
  poster: Buffer.from('poster'),
  pieces: {
    main: Buffer.from('main gif'),
    side: Buffer.from('side gif'),
    featured: Buffer.from('featured gif'),
  },
};

const userRef = db.collection('users').doc(USER_ID);
const credits = async () => (await userRef.get()).data()?.credits;

const order = async (avatarId: string | null = null) => {
  const { artwork } = await orderArtwork(USER_ID, {
    prompt: 'A camp. Smoke rises.',
    style: 'pixel',
    avatarId,
  });
  return { userId: USER_ID, artworkId: artwork.id };
};
const read = ({ artworkId }: { artworkId: string }) =>
  artworksRepo.getArtwork(USER_ID, artworkId);

const savedFiles = async () => {
  const [files] = await bucket.getFiles({
    prefix: `users/${USER_ID}/artworks/`,
  });
  return files.map(({ name }) => name);
};

const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

beforeEach(async () => {
  vi.clearAllMocks();
  await userRef.set({ credits: 20 });
  mockGenerateImage.mockResolvedValue([PICTURE]);
  mockGenerateLoop.mockResolvedValue(VIDEO);
  mockMakeArtworkFiles.mockResolvedValue(FILES);
});
afterEach(async () => {
  await db.recursiveDelete(userRef);
  await bucket.deleteFiles({ prefix: `users/${USER_ID}/` });
});

describe('runArtworkJob', () => {
  it('makes the picture, the loop and the files', async () => {
    const job = await order();

    await runArtworkJob(job);

    expect(mockGenerateImage).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('A camp. Smoke rises.'),
      { aspectRatio: '9:16' },
    );
    expect(mockGenerateLoop).toHaveBeenCalledExactlyOnceWith(
      PICTURE,
      expect.stringContaining('A camp. Smoke rises.'),
    );
    expect(mockMakeArtworkFiles).toHaveBeenCalledExactlyOnceWith(VIDEO);

    const artwork = await read(job);
    expect(artwork?.status).toBe('ready');
    expect(artwork?.media?.pieces).toEqual([
      expect.objectContaining({ id: 'main', width: 506, height: 800 }),
      expect.objectContaining({ id: 'side', width: 100, height: 800 }),
      expect.objectContaining({ id: 'featured', width: 630, height: 945 }),
    ]);
    expect(await credits()).toBe(14);
  });

  it('saves files that anyone with the link can download', async () => {
    const job = await order();
    await runArtworkJob(job);

    const media = (await read(job))?.media;
    const [main] = media?.pieces ?? [];
    expect(main).toMatchObject({
      path: `users/${USER_ID}/artworks/${job.artworkId}/steam-artwork-main.gif`,
      bytes: 'main gif'.length,
    });
    const [content] = await bucket.file(main!.path).download();
    expect(content.toString()).toBe('main gif');

    const [metadata] = await bucket.file(main!.path).getMetadata();
    const token = new URL(main!.url).searchParams.get('token');
    expect(metadata).toMatchObject({
      contentType: 'image/gif',
      metadata: {
        firebaseStorageDownloadTokens: token,
        aiGenerated: 'true',
        generator: config.geminiVideoModel,
      },
    });
  });

  it('gives the picture of the selected avatar to the model', async () => {
    const storagePath = `users/${USER_ID}/generated-avatars/wolf.png`;
    await bucket.file(storagePath).save(Buffer.from('wolf'));
    const avatarId = await addImageToLibrary(
      USER_ID,
      TestFactory.generatedImage(USER_ID, { storagePath }),
    );

    await runArtworkJob(await order(avatarId));

    expect(mockGenerateImage).toHaveBeenCalledWith(
      expect.stringContaining('The attached picture shows the main character.'),
      {
        aspectRatio: '9:16',
        reference: { bytes: Buffer.from('wolf'), mimeType: 'image/png' },
      },
    );
  });

  it('makes an artwork one time only when the job comes two times', async () => {
    const job = await order();

    await Promise.all([runArtworkJob(job), runArtworkJob(job)]);
    await runArtworkJob(job);

    expect(mockGenerateImage).toHaveBeenCalledTimes(1);
    expect(mockGenerateLoop).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'the picture is blocked',
      () => mockGenerateImage.mockRejectedValue(new ContentPolicyError('no')),
      'blocked',
    ],
    [
      'the model returns no picture',
      () => mockGenerateImage.mockResolvedValue([]),
      'error',
    ],
    [
      'the video is blocked',
      () => mockGenerateLoop.mockRejectedValue(new ContentPolicyError('no')),
      'blocked',
    ],
    [
      'the video model does not answer',
      () => mockGenerateLoop.mockRejectedValue(new ServiceUnavailableError()),
      'unavailable',
    ],
    [
      'the files cannot be made',
      () => mockMakeArtworkFiles.mockRejectedValue(new Error('too large')),
      'error',
    ],
  ])('gives the credits back when %s', async (_, prepare, failure) => {
    prepare();
    const job = await order();

    await runArtworkJob(job);

    expect(await read(job)).toMatchObject({ status: 'failed', failure });
    expect(await credits()).toBe(20);
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it('gives the credits back when the selected avatar is gone', async () => {
    const job = await order('deleted-avatar');

    await runArtworkJob(job);

    expect(await read(job)).toMatchObject({ status: 'failed' });
    expect(mockGenerateImage).not.toHaveBeenCalled();
    expect(await credits()).toBe(20);
  });

  it('keeps no files when one of them cannot be saved', async () => {
    const save = artworksRepo.saveArtworkFile;
    const saving = vi
      .spyOn(artworksRepo, 'saveArtworkFile')
      .mockImplementation((job, name, ...rest) =>
        name === 'poster.jpg'
          ? Promise.reject(new Error('storage is down'))
          : save(job, name, ...rest),
      );
    const job = await order();

    await runArtworkJob(job);
    saving.mockRestore();

    expect(await read(job)).toMatchObject({ status: 'failed' });
    expect(await savedFiles()).toEqual([]);
  });

  it('keeps no files when the artwork failed in the meantime', async () => {
    const job = await order();
    mockMakeArtworkFiles.mockImplementationOnce(async () => {
      await failArtwork(job, 'unavailable');
      return FILES;
    });

    await runArtworkJob(job);

    expect(await read(job)).toMatchObject({ status: 'failed', media: null });
    expect(await savedFiles()).toEqual([]);
    expect(await credits()).toBe(20);
  });

  it('keeps nothing when the account is deleted while it is made', async () => {
    const job = await order();
    mockMakeArtworkFiles.mockImplementationOnce(async () => {
      await db.recursiveDelete(userRef);
      return FILES;
    });

    await expect(runArtworkJob(job)).resolves.toBeUndefined();

    expect(await savedFiles()).toEqual([]);
    expect(await read(job)).toBeUndefined();
  });

  it('does nothing for an account that was deleted', async () => {
    const job = await order();
    await db.recursiveDelete(userRef);

    await expect(runArtworkJob(job)).resolves.toBeUndefined();
    expect(mockGenerateImage).not.toHaveBeenCalled();
  });
});
