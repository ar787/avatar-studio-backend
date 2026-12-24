import { BadRequestError } from '@/utils/errors/ApiErrors.js';

export const ARTWORK_PROMPT_MAX_LENGTH = 300;

export const ARTWORK_STYLES = {
  oilPainting: 'Painterly fantasy art, rich colors, soft brush strokes',
  anime: 'Anime illustration, clean lines, cinematic light',
  toon: '3D cartoon render, soft studio light',
  pixel: 'Detailed 16-bit pixel art with a limited palette',
  darkFantasy: 'Dark fantasy painting, dramatic light, rich detail',
  neon: 'Neon cyberpunk illustration, magenta and cyan light',
} as const;

export type ArtworkStyle = keyof typeof ARTWORK_STYLES;

export const parseArtworkStyle = (value: unknown): ArtworkStyle => {
  if (typeof value !== 'string' || !Object.hasOwn(ARTWORK_STYLES, value)) {
    throw new BadRequestError(
      `style must be one of: ${Object.keys(ARTWORK_STYLES).join(', ')}`,
    );
  }
  return value as ArtworkStyle;
};

/** Steam does not accept an artwork file that is larger than 5 MB. */
export const STEAM_MAX_FILE_BYTES = 5_000_000;

/**
 * The files that a user uploads to Steam. Each one is a column of a canvas
 * that is cut from the middle of the video. The Artwork Showcase shows its
 * two files with a space of 7 pixels between them.
 */
export const STEAM_PIECES = {
  main: { canvas: { width: 613, height: 800 }, x: 0, width: 506 },
  side: { canvas: { width: 613, height: 800 }, x: 513, width: 100 },
  featured: { canvas: { width: 630, height: 945 }, x: 0, width: 630 },
} as const;

export type SteamPieceId = keyof typeof STEAM_PIECES;

export const STEAM_FILE_NAMES: Readonly<Record<SteamPieceId, string>> = {
  main: 'steam-artwork-main.gif',
  side: 'steam-artwork-side.gif',
  featured: 'steam-featured-artwork.gif',
};

/** The prompt for the still picture that the loop starts from. */
export const buildPicturePrompt = (
  description: string,
  style: ArtworkStyle,
  keepCharacter: boolean,
) =>
  [
    'Create one tall vertical illustration.',
    ...(keepCharacter
      ? [
          'The attached picture shows the main character. Draw the same character: keep the face, the hair, the clothes and the colors.',
        ]
      : []),
    `Description from the user: ${description}`,
    'The description also says what moves later in an animation. Draw one still moment of it.',
    `Style: ${ARTWORK_STYLES[style]}.`,
    'Composition: one main subject, in the middle or a little to the left. Keep the face away from the right edge. Keep the top 15% and the bottom 15% free of important details, but fill them with the scene.',
    'A character is an original adult character. It does not look like a real person, or like a known character from a game, a film or a comic.',
    'No nudity, no gore, no text, no logo, no frame, no watermark.',
  ].join('\n');

/** The prompt for the loop. The user's own words decide what moves. */
export const buildLoopPrompt = (description: string) =>
  [
    'Use this image as both the starting frame and the final frame. Make a seamless loop.',
    `What the user wants to see: ${description}`,
    'The camera does not move: no zoom, no pan, no cut. The subject stays in the same place and keeps the same face, body and pose.',
    'Only the things that the user names move, in one continuous natural motion that starts immediately and ends as it began.',
    'Keep the art style, the colors and the light of the image. No fast flashes, no new objects, no text. No speech, no music.',
  ].join('\n');
