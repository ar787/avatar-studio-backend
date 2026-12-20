import { FieldValue } from 'firebase-admin/firestore';
import type { StyleTemplate } from './avatars.utils.js';

export type Adjustments = Record<string, number>;
export type PresetType =
  | 'grayscale'
  | 'sepia'
  | 'vintage'
  | 'kodachrome'
  | 'brownie'
  | 'polaroid'
  | 'blackwhite'
  | 'invert';
export type AvatarReport = {
  userId: string;
  avatarId: string;
  reason: string;
  note: string;
  prompt: string;
  /** Copy of the image under `reports/`, kept if the user deletes theirs. */
  imagePath: string | null;
};

export type ImageExtension = 'png' | 'jpg' | 'webp';

export type GeneratedImage = {
  url: string;
  prompt: string;
  storagePath: string;
  extension: ImageExtension;
  createdAt: Date | FieldValue;
  adjustments?: Adjustments;
  preset?: PresetType;
  /** Marks images made by an AI model (EU AI Act Art. 50). */
  aiGenerated?: boolean;
  generator?: string;
  /** The style template the image was generated with. */
  style?: StyleTemplate;
};
