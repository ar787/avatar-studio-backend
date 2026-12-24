import { describe, expect, it } from 'vitest';

import { BadRequestError } from '@/utils/errors/ApiErrors.js';
import {
  ARTWORK_STYLES,
  buildLoopPrompt,
  buildPicturePrompt,
  parseArtworkStyle,
  STEAM_PIECES,
} from './artworks.utils.js';

describe('parseArtworkStyle', () => {
  it.each(Object.keys(ARTWORK_STYLES))('accepts "%s"', (style) => {
    expect(parseArtworkStyle(style)).toBe(style);
  });

  it.each([undefined, null, '', 'none', 'simpsons', 'toString', 42])(
    'refuses %j',
    (style) => {
      expect(() => parseArtworkStyle(style)).toThrow(BadRequestError);
    },
  );
});

describe('the prompts', () => {
  it('put the description and the style into the picture prompt', () => {
    const prompt = buildPicturePrompt('A camp. Smoke rises.', 'pixel', false);

    expect(prompt).toContain('A camp. Smoke rises.');
    expect(prompt).toContain(ARTWORK_STYLES.pixel);
    expect(prompt).not.toContain('attached picture');
  });

  it('ask for the same character when there is a reference', () => {
    expect(buildPicturePrompt('A camp.', 'pixel', true)).toContain(
      'The attached picture shows the main character.',
    );
  });

  it('put the description into the loop prompt and keep the camera still', () => {
    const prompt = buildLoopPrompt('Smoke rises.');

    expect(prompt).toContain('Smoke rises.');
    expect(prompt).toContain('The camera does not move');
  });
});

describe('STEAM_PIECES', () => {
  it.each(Object.entries(STEAM_PIECES))(
    'keeps %s inside its canvas',
    (_, { canvas, x, width }) => {
      expect(x + width).toBeLessThanOrEqual(canvas.width);
    },
  );
});
