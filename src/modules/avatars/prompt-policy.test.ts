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

  it('counts emoji as one character each', () => {
    const prompt = '🐺'.repeat(PROMPT_MAX_LENGTH);

    expect(validatePrompt(prompt)).toBe(prompt);
  });
});
