import { vi, describe, it, expect, beforeEach } from 'vitest';

const mockGenerateImage = vi.hoisted(() =>
  vi.fn<
    (...args: unknown[]) => Promise<{ bytes: Buffer; mimeType: string }[]>
  >(),
);
const mockReserveGenerationCredit = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<number>>(),
);
const mockGetUserProfile = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<unknown>>(),
);
const mockRefundGenerationCredit = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<void>>(),
);
const mockCopyFile = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<void>>(),
);
const mockNewReportId = vi.hoisted(() => vi.fn<() => string>());
const mockSaveReport = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<void>>(),
);
const mockGetFileReference = vi.hoisted(() => vi.fn());
const mockAddImageToLibrary = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<string>>(),
);
const mockGetPermanentUrl = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => string>(),
);
const mockFetchGeneratedAvatars = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<unknown>>(),
);
const mockDeductCredits = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<number>>(),
);
const mockAddCredits = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<void>>(),
);
const mockSharedGetStream = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<unknown>>(),
);
const mockGetAvatarById = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<unknown>>(),
);
const mockUploadImage = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<void>>(),
);

vi.mock('../providers/gemini.provider.js', () => ({
  generateImage: mockGenerateImage,
}));

vi.mock('../avatars.repository.js', () => ({
  getFileReference: mockGetFileReference,
  addImageToLibrary: mockAddImageToLibrary,
  getPermanentUrl: mockGetPermanentUrl,
  fetchGeneratedAvatars: mockFetchGeneratedAvatars,
  getAvatarById: mockGetAvatarById,
  uploadImage: mockUploadImage,
  copyFile: mockCopyFile,
  newReportId: mockNewReportId,
  saveReport: mockSaveReport,
}));

vi.mock('@/modules/users/service/user.service.js', () => ({
  deductCredits: mockDeductCredits,
  addCredits: mockAddCredits,
  reserveGenerationCredit: mockReserveGenerationCredit,
  refundGenerationCredit: mockRefundGenerationCredit,
  getUserProfile: mockGetUserProfile,
  utcDay: () => '2026-12-17',
}));

vi.mock('./avatar-shared.service.js', () => ({
  getAvatarStream: mockSharedGetStream,
}));

import {
  generateImages,
  getGeneratedAvatars,
  getAvatarStream,
  reportGeneratedAvatar,
  uploadEditedAvatar,
} from './avatar-generator.service.js';
import { STYLE_TEMPLATES } from '../avatars.utils.js';
import {
  BadRequestError,
  ContentPolicyError,
  ForbiddenError,
  InternalServerError,
  NotFoundError,
} from '@/utils/errors/ApiErrors.js';

const mockFile = {
  save: vi.fn<(...args: unknown[]) => Promise<void>>(),
  createReadStream: vi.fn(),
};

describe('generateImages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetFileReference.mockReturnValue(mockFile);
    mockGetPermanentUrl.mockReturnValue('https://storage.example.com/img.png');
    mockFile.save.mockResolvedValue(undefined);
    mockAddImageToLibrary.mockResolvedValue('doc-id-abc');
    mockReserveGenerationCredit.mockResolvedValue(4);
    mockRefundGenerationCredit.mockResolvedValue(undefined);
    mockGenerateImage.mockResolvedValue([
      { bytes: Buffer.from('fake-png-bytes'), mimeType: 'image/png' },
    ]);
  });

  it('takes 1 credit for today and returns the generated avatars', async () => {
    const result = await generateImages('a cat', 'user-123');

    expect(mockReserveGenerationCredit).toHaveBeenCalledWith(
      'user-123',
      '2026-12-17',
    );
    expect(mockGenerateImage).toHaveBeenCalledWith(expect.any(String));
    expect(result).toEqual({
      generatedAvatarUrls: ['https://storage.example.com/img.png'],
      avatars: [
        { id: 'doc-id-abc', url: 'https://storage.example.com/img.png' },
      ],
      remainingCredits: 4,
      message: 'Images generated and stored successfully',
    });
  });

  it('cleans the prompt before generation and saving', async () => {
    await generateImages('  a   dog\n', 'user-456');

    expect(mockGenerateImage).toHaveBeenCalledWith(
      expect.stringContaining('\na dog\n'),
    );
    expect(mockAddImageToLibrary).toHaveBeenCalledWith(
      'user-456',
      expect.objectContaining({ prompt: 'a dog' }),
    );
  });

  it('saves the image marked as AI-generated and adds it to the library', async () => {
    await generateImages('a dog', 'user-456', 'pixel');

    expect(mockFile.save).toHaveBeenCalledWith(
      Buffer.from('fake-png-bytes'),
      expect.objectContaining({
        contentType: 'image/png',
        metadata: expect.objectContaining({
          metadata: expect.objectContaining({
            aiGenerated: 'true',
            generator: 'gemini-nano-banana-2.1',
          }),
        }),
      }),
    );
    expect(mockAddImageToLibrary).toHaveBeenCalledWith(
      'user-456',
      expect.objectContaining({
        prompt: 'a dog',
        style: 'pixel',
        extension: 'png',
        aiGenerated: true,
        generator: 'gemini-nano-banana-2.1',
        url: 'https://storage.example.com/img.png',
      }),
    );
  });

  it.each([
    ['image/jpeg', 'jpg', 'image/jpeg'],
    ['image/webp', 'webp', 'image/webp'],
    ['image/heic', 'png', 'image/png'],
  ])('saves a %s image as .%s', async (mimeType, extension, contentType) => {
    mockGenerateImage.mockResolvedValue([
      { bytes: Buffer.from('bytes'), mimeType },
    ]);

    await generateImages('a dog', 'user-456');

    expect(mockGetFileReference).toHaveBeenCalledWith(
      expect.stringMatching(new RegExp(`\\.${extension}$`)),
    );
    expect(mockFile.save).toHaveBeenCalledWith(
      Buffer.from('bytes'),
      expect.objectContaining({ contentType }),
    );
    expect(mockAddImageToLibrary).toHaveBeenCalledWith(
      'user-456',
      expect.objectContaining({ extension }),
    );
  });

  it('adds the content restrictions to the image prompt', async () => {
    await generateImages('a dog', 'user-456');

    const [prompt] = mockGenerateImage.mock.calls[0] as [string];
    expect(prompt).toContain('No real people and no existing franchise');
    expect(prompt).toContain('No nudity and no gore');
  });

  it.each([
    ['a blocked term', 'Spider-Man on a roof', undefined, ContentPolicyError],
    ['an empty prompt', '   ', undefined, BadRequestError],
    ['an unknown style', 'a cat', 'watercolor', BadRequestError],
  ])(
    'rejects %s before taking a credit',
    async (_, prompt, style, errorClass) => {
      await expect(generateImages(prompt, 'user-123', style)).rejects.toThrow(
        errorClass,
      );

      expect(mockReserveGenerationCredit).not.toHaveBeenCalled();
      expect(mockGenerateImage).not.toHaveBeenCalled();
    },
  );

  it('refunds the credit but keeps the daily slot when Gemini blocks the request', async () => {
    mockGenerateImage.mockRejectedValue(new ContentPolicyError('refused'));

    await expect(generateImages('a cat', 'user-123')).rejects.toThrow(
      'refused',
    );

    expect(mockRefundGenerationCredit).toHaveBeenCalledWith(
      'user-123',
      '2026-12-17',
      { releaseDailySlot: false },
    );
  });

  it('refunds the credit and the daily slot when generation fails', async () => {
    mockGenerateImage.mockRejectedValue(new Error('Gemini down'));

    await expect(generateImages('a cat', 'user-123')).rejects.toThrow(
      'Gemini down',
    );

    expect(mockRefundGenerationCredit).toHaveBeenCalledWith(
      'user-123',
      '2026-12-17',
      { releaseDailySlot: true },
    );
  });

  it('refunds the credit when the provider returns no image', async () => {
    mockGenerateImage.mockResolvedValue([]);

    await expect(generateImages('a cat', 'user-123')).rejects.toThrow(
      InternalServerError,
    );

    expect(mockRefundGenerationCredit).toHaveBeenCalledTimes(1);
  });

  it('refunds the credit when saving fails', async () => {
    mockFile.save.mockRejectedValue(new Error('Storage down'));

    await expect(generateImages('a cat', 'user-123')).rejects.toThrow(
      'Storage down',
    );

    expect(mockRefundGenerationCredit).toHaveBeenCalledTimes(1);
  });

  it('saves nothing when the account was deleted while the image was made', async () => {
    mockGetUserProfile.mockRejectedValueOnce(
      new NotFoundError('User profile not found in database'),
    );

    await expect(generateImages('a cat', 'user-123')).rejects.toThrow(
      NotFoundError,
    );

    expect(mockFile.save).not.toHaveBeenCalled();
    expect(mockAddImageToLibrary).not.toHaveBeenCalled();
  });

  it('keeps the original error when the refund also fails', async () => {
    mockGenerateImage.mockRejectedValue(new Error('Gemini down'));
    mockRefundGenerationCredit.mockRejectedValue(new Error('Firestore down'));
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    await expect(generateImages('a cat', 'user-123')).rejects.toThrow(
      'Gemini down',
    );

    expect(consoleError).toHaveBeenCalledTimes(1);
    consoleError.mockRestore();
  });

  it('does NOT refund when taking the credit fails', async () => {
    mockReserveGenerationCredit.mockRejectedValue(
      new ForbiddenError('Insufficient credits.'),
    );

    await expect(generateImages('a cat', 'user-123')).rejects.toThrow(
      'Insufficient credits.',
    );

    expect(mockGenerateImage).not.toHaveBeenCalled();
    expect(mockRefundGenerationCredit).not.toHaveBeenCalled();
  });
});

describe('getGeneratedAvatars', () => {
  it('delegates to avatarRepo.fetchGeneratedAvatars', async () => {
    const fakeAvatars = [{ id: '1', url: 'https://x.com/a.png' }];
    mockFetchGeneratedAvatars.mockResolvedValue(fakeAvatars);

    const result = await getGeneratedAvatars('user-123');

    expect(mockFetchGeneratedAvatars).toHaveBeenCalledWith('user-123');
    expect(result).toBe(fakeAvatars);
  });
});

describe('getAvatarStream', () => {
  it('calls avatarSharedService with the correct storage path', async () => {
    const fakeStream = { pipe: vi.fn() };
    mockSharedGetStream.mockResolvedValue(fakeStream);

    const result = await getAvatarStream('user-789', 'image-123.png');

    expect(mockSharedGetStream).toHaveBeenCalledWith(
      'image-123.png',
      'users/user-789/generated-avatars/image-123.png',
    );
    expect(result).toBe(fakeStream);
  });
});

describe('generateImages — style templates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetFileReference.mockReturnValue(mockFile);
    mockGetPermanentUrl.mockReturnValue('https://storage.example.com/img.png');
    mockFile.save.mockResolvedValue(undefined);
    mockAddImageToLibrary.mockResolvedValue('doc-id-abc');
    mockReserveGenerationCredit.mockResolvedValue(4);
    mockGenerateImage.mockResolvedValue([
      { bytes: Buffer.from('bytes'), mimeType: 'image/png' },
    ]);
  });

  it.each(
    Object.keys(STYLE_TEMPLATES).filter((k) => k !== 'none') as Exclude<
      keyof typeof STYLE_TEMPLATES,
      'none'
    >[],
  )('injects the %s style lines into the prompt', async (style) => {
    await generateImages('a person', 'user-1', style);

    expect(mockGenerateImage).toHaveBeenCalledWith(
      expect.stringContaining(STYLE_TEMPLATES[style]),
    );
  });

  it('falls back to the "none" style when style is omitted', async () => {
    await generateImages('a person', 'user-1');

    expect(mockGenerateImage).toHaveBeenCalledWith(
      expect.stringContaining(STYLE_TEMPLATES.none),
    );
  });

  it('uses the "none" style when style is explicitly "none"', async () => {
    await generateImages('a person', 'user-1', 'none');

    expect(mockGenerateImage).toHaveBeenCalledWith(
      expect.stringContaining(STYLE_TEMPLATES.none),
    );
  });
});

const FAKE_ORIGINAL_AVATAR = {
  url: 'https://storage.example.com/original.png',
  prompt: 'anime ninja',
  storagePath: 'users/user-123/generated-avatars/original.png',
  extension: 'png' as const,
  createdAt: new Date(),
};

const FAKE_FILE = {
  buffer: Buffer.from('fake-edited-image'),
  mimetype: 'image/png',
  originalname: 'edited.png',
} as Express.Multer.File;

describe('uploadEditedAvatar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAvatarById.mockResolvedValue(FAKE_ORIGINAL_AVATAR);
    mockUploadImage.mockResolvedValue(undefined);
    mockGetPermanentUrl.mockReturnValue(
      'https://storage.example.com/edited.png',
    );
    mockAddImageToLibrary.mockResolvedValue('new-avatar-doc-id');
    mockDeductCredits.mockResolvedValue(4);
  });

  it('throws NotFoundError when the original avatar does not exist', async () => {
    mockGetAvatarById.mockResolvedValue(undefined);

    await expect(
      uploadEditedAvatar('user-123', 'bad-id', FAKE_FILE),
    ).rejects.toThrow(NotFoundError);

    expect(mockDeductCredits).not.toHaveBeenCalled();
  });

  it('deducts 1 credit after validating the avatar', async () => {
    await uploadEditedAvatar('user-123', 'avatar-abc', FAKE_FILE);

    expect(mockGetAvatarById).toHaveBeenCalledWith('avatar-abc', 'user-123');
    expect(mockDeductCredits).toHaveBeenCalledWith('user-123', 1);
  });

  it('uploads the file and saves the doc with correct base fields', async () => {
    await uploadEditedAvatar('user-123', 'avatar-abc', FAKE_FILE);

    expect(mockUploadImage).toHaveBeenCalledWith(
      expect.stringContaining('users/user-123/generated-avatars/'),
      FAKE_FILE,
      expect.any(String),
    );
    expect(mockAddImageToLibrary).toHaveBeenCalledWith(
      'user-123',
      expect.objectContaining({
        prompt: 'anime ninja',
        extension: 'png',
        url: 'https://storage.example.com/edited.png',
      }),
    );
  });

  it('includes adjustments and preset in the saved doc when provided', async () => {
    const adjustments = { brightness: 0.79, contrast: 0 };

    await uploadEditedAvatar(
      'user-123',
      'avatar-abc',
      FAKE_FILE,
      adjustments,
      'invert',
    );

    expect(mockAddImageToLibrary).toHaveBeenCalledWith(
      'user-123',
      expect.objectContaining({ adjustments, preset: 'invert' }),
    );
  });

  it('omits adjustments and preset from the saved doc when not provided', async () => {
    await uploadEditedAvatar('user-123', 'avatar-abc', FAKE_FILE);

    expect(mockAddImageToLibrary).toHaveBeenCalledWith(
      'user-123',
      expect.not.objectContaining({
        adjustments: expect.anything(),
        preset: expect.anything(),
      }),
    );
  });

  it('returns avatarId, url, prompt, extension and remainingCredits', async () => {
    const result = await uploadEditedAvatar(
      'user-123',
      'avatar-abc',
      FAKE_FILE,
    );

    expect(result).toEqual({
      avatar: expect.objectContaining({
        avatarId: 'new-avatar-doc-id',
        url: 'https://storage.example.com/edited.png',
        prompt: 'anime ninja',
        extension: 'png',
      }),
      remainingCredits: 4,
    });
  });

  it('includes adjustments and preset in the return value when provided', async () => {
    const adjustments = { brightness: 0.5 };

    const result = await uploadEditedAvatar(
      'user-123',
      'avatar-abc',
      FAKE_FILE,
      adjustments,
      'grayscale',
    );

    expect(result.avatar).toMatchObject({ adjustments, preset: 'grayscale' });
  });

  it('refunds 1 credit when the upload fails', async () => {
    mockUploadImage.mockRejectedValue(new Error('Storage unavailable'));

    await expect(
      uploadEditedAvatar('user-123', 'avatar-abc', FAKE_FILE),
    ).rejects.toThrow('Storage unavailable');

    expect(mockAddCredits).toHaveBeenCalledWith('user-123', 1);
  });

  it('does NOT refund when deductCredits itself fails', async () => {
    mockDeductCredits.mockRejectedValue(new Error('Insufficient credits.'));

    await expect(
      uploadEditedAvatar('user-123', 'avatar-abc', FAKE_FILE),
    ).rejects.toThrow('Insufficient credits.');

    expect(mockAddCredits).not.toHaveBeenCalled();
  });
});

describe('reportGeneratedAvatar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAvatarById.mockResolvedValue(FAKE_ORIGINAL_AVATAR);
    mockNewReportId.mockReturnValue('report-1');
    mockCopyFile.mockResolvedValue(undefined);
    mockSaveReport.mockResolvedValue(undefined);
  });

  it('copies the image and saves the report with a trimmed note', async () => {
    const result = await reportGeneratedAvatar(
      'user-123',
      'avatar-abc',
      'real_person_or_character',
      '  looks like a celebrity  ',
    );

    expect(result).toEqual({ reportId: 'report-1' });
    expect(mockGetAvatarById).toHaveBeenCalledWith('avatar-abc', 'user-123');
    expect(mockCopyFile).toHaveBeenCalledWith(
      FAKE_ORIGINAL_AVATAR.storagePath,
      'reports/report-1.png',
    );
    expect(mockSaveReport).toHaveBeenCalledWith('report-1', {
      userId: 'user-123',
      avatarId: 'avatar-abc',
      reason: 'real_person_or_character',
      note: 'looks like a celebrity',
      prompt: FAKE_ORIGINAL_AVATAR.prompt,
      imagePath: 'reports/report-1.png',
    });
  });

  it('accepts a report without a note', async () => {
    await reportGeneratedAvatar('user-123', 'avatar-abc', 'other', undefined);

    expect(mockSaveReport).toHaveBeenCalledWith(
      'report-1',
      expect.objectContaining({ note: '' }),
    );
  });

  it('still saves the report when the image copy fails', async () => {
    mockCopyFile.mockRejectedValue(new Error('No such object'));

    await reportGeneratedAvatar('user-123', 'avatar-abc', 'sexual', '');

    expect(mockSaveReport).toHaveBeenCalledWith(
      'report-1',
      expect.objectContaining({ imagePath: null }),
    );
  });

  it.each([
    ['an unknown reason', 'avatar-abc', 'boring', ''],
    ['a reason that is not text', 'avatar-abc', 3, ''],
    ['a note that is not text', 'avatar-abc', 'other', 5],
    ['a note over 500 characters', 'avatar-abc', 'other', 'x'.repeat(501)],
    ['an invalid avatar id', '../x', 'other', ''],
  ])('rejects %s', async (_, avatarId, reason, note) => {
    await expect(
      reportGeneratedAvatar('user-123', avatarId, reason, note),
    ).rejects.toThrow(BadRequestError);

    expect(mockSaveReport).not.toHaveBeenCalled();
  });

  it('throws NotFoundError when the avatar does not exist', async () => {
    mockGetAvatarById.mockResolvedValue(undefined);

    await expect(
      reportGeneratedAvatar('user-123', 'missing', 'other', ''),
    ).rejects.toThrow(NotFoundError);

    expect(mockSaveReport).not.toHaveBeenCalled();
  });
});
