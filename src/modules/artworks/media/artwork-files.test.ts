/**
 * Uses the real programs — requires `ffmpeg` and `gifsicle` on the PATH.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { STEAM_MAX_FILE_BYTES } from '../artworks.utils.js';
import { makeArtworkFiles, type ArtworkFiles } from './artwork-files.js';
import { runCommand } from './run-command.js';

let directory: string;

/** A 3-second test video with the size and the sound of a generated one. */
const makeVideo = async (filter: string) => {
  const file = path.join(directory, 'input.mp4');
  await runCommand('ffmpeg', [
    ...['-v', 'error', '-y', '-f', 'lavfi', '-i', filter],
    ...['-f', 'lavfi', '-i', 'sine=frequency=440:duration=3'],
    ...['-t', '3', '-c:v', 'libx264', '-preset', 'ultrafast'],
    ...['-pix_fmt', 'yuv420p', '-shortest', file],
  ]);
  return readFile(file);
};

/** `codec,width,height,frames` of each stream. */
const streamsOf = async (content: Buffer, name: string) => {
  const file = path.join(directory, name);
  await writeFile(file, content);
  const output = await runCommand('ffprobe', [
    ...['-v', 'error', '-count_frames', '-of', 'csv=p=0'],
    '-show_entries',
    'stream=codec_name,width,height,nb_read_frames',
    file,
  ]);
  return output.toString().trim().split('\n');
};

beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'artwork-test-'));
});
afterAll(() => rm(directory, { recursive: true, force: true }));

describe('makeArtworkFiles', () => {
  let files: ArtworkFiles;

  beforeAll(async () => {
    files = await makeArtworkFiles(
      await makeVideo('testsrc2=size=720x1280:rate=24'),
    );
  }, 120_000);

  it('makes a preview without sound', async () => {
    const streams = await streamsOf(files.preview, 'preview.mp4');

    expect(streams).toEqual([expect.stringMatching(/^h264,630,946,\d+$/)]);
  });

  it('makes a poster with the size of the preview', async () => {
    const streams = await streamsOf(files.poster, 'poster.jpg');

    expect(streams).toEqual([expect.stringMatching(/^mjpeg,630,946,1$/)]);
  });

  it.each([
    ['main', 'gif,506,800,45'],
    ['side', 'gif,100,800,45'],
    ['featured', 'gif,630,945,45'],
  ] as const)('makes the file %s for Steam', async (id, stream) => {
    const piece = files.pieces[id];

    expect(await streamsOf(piece, `${id}.gif`)).toEqual([stream]);
    expect(piece.length).toBeLessThanOrEqual(STEAM_MAX_FILE_BYTES);
    // The mark of a GIF that repeats without an end.
    expect(piece.includes(Buffer.from('NETSCAPE2.0\x03\x01\x00\x00'))).toBe(
      true,
    );
  });

  it('refuses a file that is not a video', async () => {
    await expect(makeArtworkFiles(Buffer.from('not a video'))).rejects.toThrow(
      'ffmpeg failed',
    );
  });

  it('works again after a failure', async () => {
    const [failed, made] = await Promise.allSettled([
      makeArtworkFiles(Buffer.from('not a video')),
      makeArtworkFiles(await makeVideo('testsrc=size=90x160:rate=24')),
    ]);

    expect([failed.status, made.status]).toEqual(['rejected', 'fulfilled']);
  }, 120_000);
});
