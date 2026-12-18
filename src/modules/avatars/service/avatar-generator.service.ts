import { FieldValue } from 'firebase-admin/firestore';
import { v4 as uuidv4 } from 'uuid';

import {
  BadRequestError,
  ContentPolicyError,
  InternalServerError,
  NotFoundError,
} from '@/utils/errors/ApiErrors.js';
import { generateImage, isTextFlagged } from '../providers/openai.provider.js';
import * as avatarRepo from '../avatars.repository.js';
import * as avatarSharedService from './avatar-shared.service.js';
import * as userService from '@/modules/users/service/user.service.js';
import config from '@/config/config.js';
import type { PresetType } from '../types.js';
import {
  parseStyle,
  REPORT_NOTE_MAX_LENGTH,
  REPORT_REASONS,
  STYLE_TEMPLATES,
  type ReportReason,
  type StyleTemplate,
} from '../avatars.utils.js';
import { validatePrompt } from '../prompt-policy.js';

/**
 * Generates an avatar from a text prompt.
 *
 * Order matters for cost and fairness: the prompt is validated and checked
 * by the moderation model before a credit is taken, and the credit (and the
 * daily slot) is given back if generating or saving fails.
 */
export const generateImages = async (
  prompt: unknown,
  userId: string,
  style?: unknown,
) => {
  const subject = validatePrompt(prompt);
  const styleTemplate = parseStyle(style);

  if (await isTextFlagged(subject)) {
    throw new ContentPolicyError(
      'This description was flagged by the safety filter. Try a different one.',
    );
  }

  const day = userService.utcDay(new Date());
  const remainingCredits = await userService.reserveGenerationCredit(
    userId,
    day,
  );

  try {
    const imageBuffers = await generateImage(
      buildAvatarPrompt(subject, styleTemplate),
      userId,
    );

    if (imageBuffers.length === 0) {
      throw new InternalServerError('AI failed to generate images');
    }

    const uploadPromises = imageBuffers.map(async (buffer, idx) => {
      const name = `image-${Date.now()}-${idx}`;
      const extension = 'png';
      const storagePath = `users/${userId}/generated-avatars/${name}.${extension}`;
      const file = avatarRepo.getFileReference(storagePath);
      const downloadToken = uuidv4();
      const bucketName = config.firebaseStorageBucket;
      const encodedPath = encodeURIComponent(storagePath);

      const url = avatarRepo.getPermanentUrl(
        bucketName,
        encodedPath,
        downloadToken,
      );

      await file.save(buffer, {
        resumable: false,
        contentType: 'image/png',
        metadata: {
          contentType: 'image/png',
          contentDisposition: 'inline',
          metadata: {
            firebaseStorageDownloadTokens: downloadToken,
            aiGenerated: 'true',
            generator: config.openaiImageModel,
          },
        },
      });

      const id = await avatarRepo.addImageToLibrary(userId, {
        url,
        storagePath,
        extension,
        prompt: subject,
        style: styleTemplate,
        aiGenerated: true,
        generator: config.openaiImageModel,
        createdAt: FieldValue.serverTimestamp(),
      });

      return { id, url };
    });

    const avatars = await Promise.all(uploadPromises);

    return {
      generatedAvatarUrls: avatars.map((avatar) => avatar.url),
      avatars,
      remainingCredits,
      message: 'Images generated and stored successfully',
    };
  } catch (error) {
    await userService
      .refundGenerationCredit(userId, day)
      .catch((refundError: unknown) => {
        // eslint-disable-next-line no-console
        console.error('[avatars] could not refund a generation credit', {
          userId,
          error: String(refundError),
        });
      });
    throw error;
  }
};

const AVATAR_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

const isReportReason = (value: unknown): value is ReportReason =>
  typeof value === 'string' &&
  (REPORT_REASONS as readonly string[]).includes(value);

/**
 * Files a report about one of the user's generated avatars. A copy of the
 * image is kept under `reports/` so the report stays useful if the user
 * deletes the original.
 */
export const reportGeneratedAvatar = async (
  userId: string,
  avatarId: unknown,
  reason: unknown,
  note: unknown,
) => {
  if (typeof avatarId !== 'string' || !AVATAR_ID_PATTERN.test(avatarId)) {
    throw new BadRequestError('avatarId is invalid');
  }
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

  const avatar = await avatarRepo.getAvatarById(avatarId, userId);
  if (avatar === undefined) {
    throw new NotFoundError(`avatar not found with id: ${avatarId}`);
  }

  const reportId = avatarRepo.newReportId();
  let imagePath: string | null = `reports/${reportId}.${avatar.extension}`;
  try {
    await avatarRepo.copyFile(avatar.storagePath, imagePath);
  } catch {
    imagePath = null;
  }

  await avatarRepo.saveReport(reportId, {
    userId,
    avatarId,
    reason,
    note: trimmedNote,
    prompt: avatar.prompt,
    imagePath,
  });

  return { reportId };
};

export const getGeneratedAvatars = async (userId: string) => {
  return avatarRepo.fetchGeneratedAvatars(userId);
};

export const getAvatarStream = (userId: string, fileName: string) => {
  const filePath = `users/${userId}/generated-avatars/${fileName}`;
  return avatarSharedService.getAvatarStream(fileName, filePath);
};

export const uploadEditedAvatar = async (
  userId: string,
  avatarId: string,
  file: Express.Multer.File,
  adjustments?: Record<string, number>,
  preset?: PresetType,
) => {
  const avatar = await avatarRepo.getAvatarById(avatarId, userId);
  if (avatar === undefined) {
    throw new NotFoundError(`avatar not found with id: ${avatarId}`);
  }

  const remainingCredits = await userService.deductCredits(userId, 1);

  try {
    const downloadToken = uuidv4();
    const name = `image-${Date.now()}-edited`;
    const storagePath = `users/${userId}/generated-avatars/${name}.${avatar.extension}`;
    await avatarRepo.uploadImage(storagePath, file, downloadToken);

    const url = avatarRepo.getPermanentUrl(
      config.firebaseStorageBucket,
      encodeURIComponent(storagePath),
      downloadToken,
    );

    const imageDoc = {
      url,
      storagePath,
      extension: avatar.extension,
      prompt: avatar.prompt,
      createdAt: FieldValue.serverTimestamp(),
      ...(adjustments !== undefined && { adjustments }),
      ...(preset !== undefined && { preset }),
    };
    const newAvatarId = await avatarRepo.addImageToLibrary(userId, imageDoc);

    return {
      avatar: {
        avatarId: newAvatarId,
        url,
        prompt: avatar.prompt,
        extension: avatar.extension,
        ...(adjustments !== undefined && { adjustments }),
        ...(preset !== undefined && { preset }),
      },
      remainingCredits,
    };
  } catch (error) {
    await userService.addCredits(userId, 1);
    throw error;
  }
};

function buildAvatarPrompt(userInput: string, style: StyleTemplate) {
  const styleLines = STYLE_TEMPLATES[style];

  return `
Professional avatar portrait.

Subject:
${userInput}

Composition:
- Head and shoulders only
- Close-up portrait crop
- Centered framing
- Facing camera
- Symmetrical composition
- 1:1 aspect ratio filling the entire frame completely edge-to-edge

Style:
${styleLines}

Background:
- Minimal
- Soft gradient or solid color
- No objects

Restrictions:
- Original character design
- No real people and no existing franchise characters
- No nudity and no gore
- No text
- No watermark
- No logo
- No extra people
- No cropped head
- No white borders, letterboxing, pillarboxing, or empty margins on the sides
`;
}
