import { describe, expect, it } from 'vitest';

import { findLoop, holdStillPixels, sampleFrames } from './loop-frames.js';

/** Gray frames of one pixel, so each value is one frame. */
const gray = (...values: number[]) => Uint8Array.from(values);

const steady = (count: number, start = 0) =>
  Array.from({ length: count }, (_, i) => start + i * 4);

describe('findLoop', () => {
  it('keeps all frames when the motion is steady', () => {
    expect(findLoop(gray(...steady(40)), 1)).toEqual({ first: 0, last: 39 });
  });

  it('leaves out the frames that hardly move at both ends', () => {
    const frames = gray(0, 0, 0, ...steady(40), 156, 156);

    expect(findLoop(frames, 1)).toEqual({ first: 3, last: 42 });
  });

  it('leaves out 5 frames at each end at most', () => {
    const still = Array.from({ length: 9 }, () => 0);
    const frames = gray(...still, ...steady(40), ...still.map(() => 156));

    expect(findLoop(frames, 1)).toEqual({ first: 5, last: 52 });
  });

  it('does not shorten a short video', () => {
    expect(findLoop(gray(0, 0, 0, 4, 8), 1)).toEqual({ first: 0, last: 4 });
  });
});

describe('sampleFrames', () => {
  it('spreads the frames evenly and keeps the first and the last', () => {
    expect(sampleFrames({ first: 2, last: 10 }, 5)).toEqual([2, 4, 6, 8, 10]);
  });

  it('gives 45 different frames of a 3-second video', () => {
    expect(new Set(sampleFrames({ first: 5, last: 66 }, 45)).size).toBe(45);
  });
});

describe('holdStillPixels', () => {
  const size = { width: 5, height: 1 };
  /** RGB frames of 5 x 1 pixels, gray, one number for each pixel. */
  const rgb = (...frames: number[][]) =>
    Buffer.from(frames.flat().flatMap((value) => [value, value, value]));

  it('removes small changes', async () => {
    const frames = rgb([50, 50, 50, 50, 50], [53, 47, 50, 56, 44]);

    await holdStillPixels(frames, size);

    // The last frame comes first in the loop, so its values stay.
    expect(frames).toEqual(rgb([53, 47, 50, 56, 44], [53, 47, 50, 56, 44]));
  });

  it('keeps real motion and the pixels next to it', async () => {
    const frames = rgb([50, 50, 50, 50, 50], [200, 53, 53, 50, 50]);

    await holdStillPixels(frames, size);

    expect(frames).toEqual(rgb([50, 50, 53, 50, 50], [200, 53, 53, 50, 50]));
  });

  it('does not change the last frame while it reads the others', async () => {
    const frames = rgb([0, 0, 0, 0, 0], [100, 0, 0, 0, 0], [200, 0, 0, 0, 0]);

    await holdStillPixels(frames, size);

    expect([frames[0], frames[15], frames[30]]).toEqual([0, 100, 200]);
  });
});
