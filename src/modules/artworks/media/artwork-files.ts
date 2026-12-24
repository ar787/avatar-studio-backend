import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import config from '@/config/config.js';
import {
  STEAM_MAX_FILE_BYTES,
  STEAM_PIECES,
  type SteamPieceId,
} from '../artworks.utils.js';
import { findLoop, holdStillPixels, sampleFrames } from './loop-frames.js';
import { runCommand } from './run-command.js';

export type ArtworkFiles = {
  /** MP4, 630 x 946, no sound. It shows all that the Steam files show. */
  preview: Buffer;
  /** JPEG, the first frame of the preview. */
  poster: Buffer;
  /** GIF files for Steam, each one below 5 MB. */
  pieces: Record<SteamPieceId, Buffer>;
};

type Size = { width: number; height: number };
type Loop = { first: number; last: number };

// The preview has the shape of Featured Artwork, with even sides for H.264.
const PREVIEW_SIZE: Size = { width: 630, height: 946 };
const PROBE_SIZE: Size = { width: 180, height: 320 };

const GIF_FRAMES = 45;
const GIF_FRAMES_PER_SECOND = 15;
const GIF_TARGET_BYTES = STEAM_MAX_FILE_BYTES - 100_000;
/** From the best quality to the smallest file. */
const GIF_STEPS = [
  { colors: 256, lossy: 30 },
  { colors: 256, lossy: 60 },
  { colors: 256, lossy: 90 },
  { colors: 128, lossy: 100 },
  { colors: 128, lossy: 140 },
  { colors: 64, lossy: 200 },
];

const ffmpeg = (args: string[], input?: Uint8Array) =>
  runCommand(config.ffmpegPath, ['-v', 'error', '-y', ...args], input);

/** Cuts the largest part with this shape from the middle, then scales it. */
const fill = ({ width, height }: Size) =>
  [
    `crop='min(iw,ih*${width}/${height})':'min(ih,iw*${height}/${width})'`,
    `scale=${width}:${height}:flags=lanczos`,
    'setsar=1',
  ].join(',');

const readLoop = async (video: string): Promise<Loop> => {
  const { width, height } = PROBE_SIZE;
  const frames = await ffmpeg([
    ...['-i', video, '-an', '-vf', `scale=${width}:${height}`],
    ...['-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
  ]);
  const loop = findLoop(frames, width * height);
  if (loop.last <= loop.first) throw new Error('The video has no motion');
  return loop;
};

const makePreview = async (video: string, { first, last }: Loop) => {
  const output = `${video}.preview.mp4`;
  await ffmpeg([
    ...['-i', video, '-an'],
    '-vf',
    `select='between(n,${first},${last})',setpts=N/FRAME_RATE/TB,${fill(PREVIEW_SIZE)}`,
    ...['-c:v', 'libx264', '-crf', '24', '-pix_fmt', 'yuv420p'],
    ...['-movflags', '+faststart', output],
  ]);
  return readFile(output);
};

const makePoster = async (video: string, { first }: Loop) => {
  const output = `${video}.poster.jpg`;
  await ffmpeg([
    ...['-i', video, '-an'],
    ...['-vf', `select='eq(n,${first})',${fill(PREVIEW_SIZE)}`],
    ...['-frames:v', '1', '-update', '1', '-q:v', '3', output],
  ]);
  return readFile(output);
};

const makePiece = async (video: string, loop: Loop, id: SteamPieceId) => {
  const { canvas, x, width } = STEAM_PIECES[id];
  const size = { width, height: canvas.height };
  const numbers = sampleFrames(loop, GIF_FRAMES);
  const selected = numbers.map((n) => `eq(n,${n})`).join('+');

  const frames = await ffmpeg([
    ...['-i', video, '-an'],
    '-vf',
    `select='${selected}',${fill(canvas)},crop=${width}:${size.height}:${x}:0`,
    ...['-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
  ]);
  if (frames.length !== numbers.length * width * size.height * 3) {
    throw new Error(`The video has too few frames for ${id}`);
  }
  await holdStillPixels(frames, size);

  const input = [
    ...['-f', 'rawvideo', '-pix_fmt', 'rgb24'],
    ...['-s', `${width}x${size.height}`, '-r', `${GIF_FRAMES_PER_SECOND}`],
    ...['-i', '-'],
  ];
  const palette = `${video}.${id}.png`;
  const plain = `${video}.${id}.plain.gif`;
  const output = `${video}.${id}.gif`;

  let colorsInPlain = 0;
  for (const { colors, lossy } of GIF_STEPS) {
    if (colors !== colorsInPlain) {
      // Two passes need much less memory than one pass with `split`.
      await ffmpeg(
        [
          ...input,
          ...['-vf', `palettegen=max_colors=${colors}:stats_mode=full`],
          ...['-update', '1', palette],
        ],
        frames,
      );
      await ffmpeg(
        [
          ...input,
          ...['-i', palette, '-lavfi'],
          'paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
          plain,
        ],
        frames,
      );
      colorsInPlain = colors;
    }
    // -O3 needs three times as long for files of the same size.
    await runCommand(config.gifsiclePath, [
      ...['-O2', `--lossy=${lossy}`, '--loopcount=forever'],
      ...[plain, '-o', output],
    ]);
    if ((await stat(output)).size <= GIF_TARGET_BYTES) return readFile(output);
  }
  throw new Error(`The file for ${id} is larger than Steam accepts`);
};

const convert = async (content: Buffer): Promise<ArtworkFiles> => {
  const directory = await mkdtemp(path.join(tmpdir(), 'artwork-'));
  try {
    const video = path.join(directory, 'source.mp4');
    await writeFile(video, content);
    const loop = await readLoop(video);

    // One after the other, to stay inside the memory of the container.
    return {
      preview: await makePreview(video, loop),
      poster: await makePoster(video, loop),
      pieces: {
        main: await makePiece(video, loop, 'main'),
        side: await makePiece(video, loop, 'side'),
        featured: await makePiece(video, loop, 'featured'),
      },
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

let previous: Promise<unknown> = Promise.resolve();

/**
 * Makes the files of an artwork from a generated video. Only one video at a
 * time is converted in a process, because each one needs much memory.
 */
export const makeArtworkFiles = (video: Buffer): Promise<ArtworkFiles> => {
  const result = previous.then(() => convert(video));
  previous = result.catch(() => undefined);
  return result;
};
