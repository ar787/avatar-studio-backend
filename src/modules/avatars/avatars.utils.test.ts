import { describe, it, expect } from 'vitest';

import {
  isStyleTemplate,
  parseStyle,
  STYLE_TEMPLATES,
} from './avatars.utils.js';
import { BadRequestError } from '@/utils/errors/ApiErrors.js';

describe('parseStyle', () => {
  it.each([undefined, null, ''])('uses "none" for %s', (value) => {
    expect(parseStyle(value)).toBe('none');
  });

  it.each(Object.keys(STYLE_TEMPLATES))('accepts "%s"', (style) => {
    expect(parseStyle(style)).toBe(style);
  });

  it('includes the styles the iOS app offers', () => {
    for (const style of [
      'anime',
      'oilPainting',
      'toon',
      'pixel',
      'darkFantasy',
      'neon',
    ]) {
      expect(isStyleTemplate(style)).toBe(true);
    }
  });

  it.each(['watercolor', 'toString', '__proto__', 3])('rejects %s', (value) => {
    expect(() => parseStyle(value)).toThrow(BadRequestError);
  });
});
