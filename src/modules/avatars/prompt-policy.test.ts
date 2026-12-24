import { describe, it, expect } from 'vitest';

import {
  normalizeForMatching,
  PROMPT_MAX_LENGTH,
  validatePrompt,
} from './prompt-policy.js';
import {
  BadRequestError,
  ContentPolicyError,
} from '@/utils/errors/ApiErrors.js';

describe('normalizeForMatching', () => {
  it('lowercases, strips accents and turns punctuation into spaces', () => {
    expect(normalizeForMatching('Spider-Man!')).toBe(' spider man ');
    expect(normalizeForMatching('Pokémon')).toBe(' pokemon ');
  });
});

describe('validatePrompt', () => {
  it('collapses whitespace and control characters', () => {
    expect(validatePrompt('  a  wolf\n\twith\u0000 glowing eyes  ')).toBe(
      'a wolf with glowing eyes',
    );
  });

  it.each([
    'a mariachi skeleton with a guitar',
    'a supersonic jet pilot cat',
    'a knight in shining armor',
    'a sloth wearing sunglasses',
    'an angel with a halo in half light',
    'steam rises from an old valve',
    'a red dead tree next to a street fighter',
  ])('allows "%s"', (prompt) => {
    expect(validatePrompt(prompt)).toBe(prompt);
  });

  it.each([
    'Spider-Man on a rooftop',
    'Pikachu as a samurai',
    'TAYLOR SWIFT as an elf',
    'a nude statue',
    'Pokémon trainer',
    'sonic the hedgehog',
    'Counter-Strike agent with a knife',
    'a DOTA 2 hero',
    'Geralt of Rivia in the rain',
    "Baldur's Gate party",
  ])('blocks "%s"', (prompt) => {
    expect(() => validatePrompt(prompt)).toThrow(ContentPolicyError);
  });

  it.each([
    ['not text', 42],
    ['missing', undefined],
    ['blank', '   '],
    ['too short', 'ab'],
    ['too long', 'a'.repeat(PROMPT_MAX_LENGTH + 1)],
  ])('rejects a prompt that is %s', (_, prompt) => {
    expect(() => validatePrompt(prompt)).toThrow(BadRequestError);
  });

  it('uses the maximum length that the caller gives', () => {
    expect(validatePrompt('a'.repeat(300), 300)).toHaveLength(300);
    expect(() => validatePrompt('a'.repeat(301), 300)).toThrow(
      new BadRequestError('prompt must be 3 to 300 characters'),
    );
  });

  it('counts emoji as one character each', () => {
    const prompt = '🐺'.repeat(PROMPT_MAX_LENGTH);

    expect(validatePrompt(prompt)).toBe(prompt);
  });
});
