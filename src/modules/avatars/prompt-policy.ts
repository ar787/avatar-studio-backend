import {
  BadRequestError,
  ContentPolicyError,
} from '@/utils/errors/ApiErrors.js';

export const PROMPT_MIN_LENGTH = 3;
export const PROMPT_MAX_LENGTH = 500;

/**
 * A starting list of franchise characters, brands, real people and explicit
 * terms. The OpenAI moderation model and the image model's own filter catch
 * what this misses; add terms here when reports show a gap.
 */
export const BLOCKED_TERMS: readonly string[] = [
  // Franchises, characters and brands.
  'pikachu',
  'pokemon',
  'mario',
  'luigi',
  'bowser',
  'zelda',
  'sonic the hedgehog',
  'batman',
  'superman',
  'spider man',
  'spiderman',
  'iron man',
  'hulk',
  'marvel',
  'dc comics',
  'disney',
  'pixar',
  'mickey mouse',
  'minnie mouse',
  'darth vader',
  'star wars',
  'yoda',
  'harry potter',
  'hogwarts',
  'pennywise',
  'freddy krueger',
  'freddy fazbear',
  'fazbear',
  'fnaf',
  'five nights',
  'jason voorhees',
  'michael myers',
  'chucky',
  'ghostface',
  'hello kitty',
  'shrek',
  'minecraft',
  'fortnite',
  'roblox',
  'among us',
  'genshin',
  'naruto',
  'goku',
  'dragon ball',
  'one piece',
  'sailor moon',
  'barbie',
  'lego',
  'nintendo',
  'playstation',
  'xbox',
  'steam logo',
  'discord logo',
  'apple logo',
  'nike',
  'adidas',
  // Real people.
  'celebrity',
  'taylor swift',
  'elon musk',
  'donald trump',
  'joe biden',
  'kim kardashian',
  'mrbeast',
  'pewdiepie',
  // Sexual or graphic content.
  'nude',
  'naked',
  'nsfw',
  'porn',
  'sexy',
  'lingerie',
  'topless',
  'hentai',
  'gore',
  'gory',
  'decapitated',
  'dismembered',
  'beheaded',
  'suicide',
  'self harm',
];

/**
 * Lowercases, strips accents and turns punctuation into spaces, padded with
 * one space on each side, so "Spider-Man!" matches "spider man" on word
 * boundaries and "mariachi" does not match "mario".
 */
export const normalizeForMatching = (text: string) => {
  const plain = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return ` ${plain} `;
};

const NORMALIZED_BLOCKED_TERMS = BLOCKED_TERMS.map(normalizeForMatching);

const isControlCharacter = (char: string) => {
  const code = char.charCodeAt(0);
  return code < 0x20 || code === 0x7f;
};

/**
 * Returns the prompt with whitespace and control characters collapsed, or
 * throws when it is not text, too short or too long (BadRequestError), or
 * names a blocked term (ContentPolicyError).
 */
export const validatePrompt = (raw: unknown): string => {
  if (typeof raw !== 'string') {
    throw new BadRequestError('prompt is required');
  }

  const cleaned = Array.from(raw, (char) =>
    isControlCharacter(char) ? ' ' : char,
  )
    .join('')
    .replace(/\s+/g, ' ')
    .trim();

  const length = Array.from(cleaned).length;
  if (length === 0) {
    throw new BadRequestError('prompt is required');
  }
  if (length < PROMPT_MIN_LENGTH || length > PROMPT_MAX_LENGTH) {
    throw new BadRequestError(
      `prompt must be ${PROMPT_MIN_LENGTH} to ${PROMPT_MAX_LENGTH} characters`,
    );
  }

  const normalized = normalizeForMatching(cleaned);
  if (NORMALIZED_BLOCKED_TERMS.some((term) => normalized.includes(term))) {
    throw new ContentPolicyError(
      'Describe an original character. Real people, existing characters, brands and explicit content are not allowed.',
    );
  }

  return cleaned;
};
