import { setImmediate as nextTurn } from 'node:timers/promises';

/** Frames to cut at each end, at most, when the loop almost stands still. */
const MAX_TRIMMED_FRAMES = 5;
const STILL_STEP = 0.4;

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

/**
 * Finds the first and the last frame of the loop. A generated loop starts
 * and ends slowly, which looks like a short pause each time it repeats, so
 * frames that hardly move are left out at both ends.
 *
 * `frames` holds gray frames of `frameSize` bytes, one after the other.
 */
export const findLoop = (
  frames: Uint8Array,
  frameSize: number,
): { first: number; last: number } => {
  const count = Math.floor(frames.length / frameSize);
  const steps: number[] = [];
  for (let frame = 1; frame < count; frame += 1) {
    const start = frame * frameSize;
    let sum = 0;
    for (let i = start; i < start + frameSize; i += 1) {
      sum += Math.abs(frames[i]! - frames[i - frameSize]!);
    }
    steps.push(sum / frameSize);
  }

  let first = 0;
  let last = count - 1;
  if (count <= 4 * MAX_TRIMMED_FRAMES) return { first, last };

  const limit = STILL_STEP * median(steps);
  while (first < MAX_TRIMMED_FRAMES && steps[first]! < limit) first += 1;
  while (last > count - 1 - MAX_TRIMMED_FRAMES && steps[last - 1]! < limit) {
    last -= 1;
  }
  return { first, last };
};

/** Picks `count` frame numbers from `first` to `last`, evenly spaced. */
export const sampleFrames = (
  { first, last }: { first: number; last: number },
  count: number,
): number[] =>
  Array.from({ length: count }, (_, i) =>
    Math.round(first + ((last - first) * i) / (count - 1)),
  );

/** Grows a mask of 0 and 1 by one pixel in all directions. */
const grow = (
  mask: Uint8Array,
  wide: Uint8Array,
  width: number,
  height: number,
) => {
  for (let y = 0, i = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1, i += 1) {
      wide[i] =
        mask[i]! |
        (x > 0 ? mask[i - 1]! : 0) |
        (x < width - 1 ? mask[i + 1]! : 0);
    }
  }
  const size = width * height;
  for (let i = 0; i < size; i += 1) {
    mask[i] =
      wide[i]! |
      (i >= width ? wide[i - width]! : 0) |
      (i < size - width ? wide[i + width]! : 0);
  }
};

/**
 * Keeps a pixel as it was in the frame before when it changes by
 * `threshold` or less. This removes the video noise from the parts that do
 * not move, which makes a GIF much smaller at the same quality.
 *
 * Changes `frames` (RGB, 3 bytes for each pixel) in place. The frames are
 * read two times, so the first frame also follows on the last one. Between
 * frames, other requests get their turn.
 */
export const holdStillPixels = async (
  frames: Uint8Array,
  { width, height }: { width: number; height: number },
  threshold = 6,
): Promise<void> => {
  const pixels = width * height;
  const frameSize = pixels * 3;
  const count = frames.length / frameSize;
  // A copy. `slice` of a Buffer would share its memory with the last frame.
  const shown = new Uint8Array(frames.subarray(frames.length - frameSize));
  const moved = new Uint8Array(pixels);
  const wide = new Uint8Array(pixels);

  for (const isLastTurn of [false, true]) {
    for (let index = 0; index < count; index += 1) {
      const frame = frames.subarray(index * frameSize, (index + 1) * frameSize);

      for (let pixel = 0, i = 0; pixel < pixels; pixel += 1, i += 3) {
        moved[pixel] =
          Math.abs(frame[i]! - shown[i]!) > threshold ||
          Math.abs(frame[i + 1]! - shown[i + 1]!) > threshold ||
          Math.abs(frame[i + 2]! - shown[i + 2]!) > threshold
            ? 1
            : 0;
      }
      grow(moved, wide, width, height);

      for (let pixel = 0, i = 0; pixel < pixels; pixel += 1, i += 3) {
        if (moved[pixel] === 0) continue;
        shown[i] = frame[i]!;
        shown[i + 1] = frame[i + 1]!;
        shown[i + 2] = frame[i + 2]!;
      }
      if (isLastTurn) frame.set(shown);

      await nextTurn();
    }
  }
};
