import { BadRequestError } from '@/utils/errors/ApiErrors.js';
import type { PresetType } from './types.js';

export const VALID_PRESETS = new Set<PresetType>([
  'grayscale',
  'sepia',
  'vintage',
  'kodachrome',
  'brownie',
  'polaroid',
  'blackwhite',
  'invert',
]);

export const STYLE_TEMPLATES = {
  none: ['- Sharp focus'].join('\n'),
  anime: [
    '- Anime illustration style',
    '- Bold outlines',
    '- Vibrant flat colors',
    '- Expressive stylized features',
  ].join('\n'),
  simpsons: [
    '- 1990s prime-time animated sitcom style',
    '- Bright yellow skin tone',
    '- Distinct round bulging eyes and a prominent overbite',
    '- Clean linework with flat, bold colors',
    '- 2D animation cel aesthetic',
  ].join('\n'),
  soviet: [
    '- Vintage Soviet propaganda poster aesthetic',
    '- Heroic and stoic expression',
    '- Bold graphic style with sharp, geometric shapes and high contrast',
    '- Limited color palette dominated by deep red, gold, and dark tones',
    '- Subtle screen-printed texture on aged, weathered paper',
  ].join('\n'),
  oilPainting: [
    '- Classical oil painting portrait in the style of the Old Masters',
    '- Rich, deep colors with smooth brushwork and subtle impasto texture',
    '- Dramatic chiaroscuro lighting with warm golden tones',
    '- Fine craquelure and painterly canvas depth',
  ].join('\n'),
  toon: [
    '- 3D cartoon character render',
    '- Soft studio lighting',
    '- Playful, slightly exaggerated proportions',
    '- Smooth materials and saturated colors',
  ].join('\n'),
  pixel: [
    '- Pixel art',
    '- Limited color palette',
    '- Crisp, clearly visible square pixels',
    '- No anti-aliasing or blur',
  ].join('\n'),
  darkFantasy: [
    '- Dark fantasy illustration',
    '- Moody, painterly atmosphere',
    '- Low-key lighting with deep shadows',
    '- Muted palette with a single accent color',
  ].join('\n'),
  neon: [
    '- Neon cyberpunk illustration',
    '- Glowing magenta and cyan rim light',
    '- Dark background',
    '- High contrast',
  ].join('\n'),
} as const;

export type StyleTemplate = keyof typeof STYLE_TEMPLATES;

export const isStyleTemplate = (value: unknown): value is StyleTemplate =>
  typeof value === 'string' && Object.hasOwn(STYLE_TEMPLATES, value);

/** Returns the requested style, 'none' when it is missing, or throws. */
export const parseStyle = (value: unknown): StyleTemplate => {
  if (value === undefined || value === null || value === '') return 'none';
  if (!isStyleTemplate(value)) {
    throw new BadRequestError(
      `style must be one of: ${Object.keys(STYLE_TEMPLATES).join(', ')}`,
    );
  }
  return value;
};

/** Reasons a user can give when reporting a generated avatar or artwork. */
export const REPORT_REASONS = [
  'sexual',
  'violent',
  'hateful',
  'real_person_or_character',
  'other',
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_NOTE_MAX_LENGTH = 500;

const isReportReason = (value: unknown): value is ReportReason =>
  typeof value === 'string' &&
  (REPORT_REASONS as readonly string[]).includes(value);

/** Returns the reason and the trimmed note of a report, or throws. */
export const parseReport = (
  reason: unknown,
  note: unknown,
): { reason: ReportReason; note: string } => {
  if (!isReportReason(reason)) {
    throw new BadRequestError(
      `reason must be one of: ${REPORT_REASONS.join(', ')}`,
    );
  }
  if (note !== undefined && note !== null && typeof note !== 'string') {
    throw new BadRequestError('note must be text');
  }
  const trimmedNote = (note ?? '').trim();
  if (Array.from(trimmedNote).length > REPORT_NOTE_MAX_LENGTH) {
    throw new BadRequestError(
      `note must be at most ${REPORT_NOTE_MAX_LENGTH} characters`,
    );
  }
  return { reason, note: trimmedNote };
};

const DOCUMENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export const isDocumentId = (value: unknown): value is string =>
  typeof value === 'string' && DOCUMENT_ID_PATTERN.test(value);

export const parseAdjustments = (
  adjustmentsStr: string,
): Record<string, number> => {
  try {
    return JSON.parse(adjustmentsStr);
  } catch {
    throw new BadRequestError('adjustments must be valid JSON');
  }
};
