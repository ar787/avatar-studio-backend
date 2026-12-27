/**
 * Centralised test data factory.
 *
 * All shared user IDs, auth helpers, and data-builder methods live here so
 * that every test file stays DRY. Import the class and call the static
 * members you need:
 *
 *   import { TestFactory } from '@/test/factories.js';
 *
 *   const album = TestFactory.album('my-id');
 *   const res = await request(app).get('/').set(TestFactory.AUTH_HEADER);
 */

import type { Album, AlbumAvatar } from '@/modules/albums/types.js';
import type { Artwork, ArtworkMedia } from '@/modules/artworks/types.js';
import type { GeneratedImage } from '@/modules/avatars/types.js';
import type { Feedback } from '@/modules/feedback/types.js';
import type { UserProfile } from '@/modules/users/types.js';
import type { CreditPurchase } from '@/modules/purchases/types.js';

export class TestFactory {
  // ── Shared user IDs ────────────────────────────────────────────────────────

  /** Used in avatars & users repository integration tests. */
  static readonly USER_ID = 'test-user-repo';

  /** Used in auth repository & service tests. */
  static readonly AUTH_USER_ID = 'test-auth-user';

  /** Primary user ID for albums repository integration tests. */
  static readonly ALBUMS_USER_ID = 'test-albums-user';

  /** Secondary user ID for albums isolation tests (other-user checks). */
  static readonly ALBUMS_OTHER_USER_ID = 'test-albums-other-user';

  /** UID value injected via x-test-uid in all controller integration tests. */
  static readonly CONTROLLER_UID = 'user-123';

  /** Used in purchases repository integration tests. */
  static readonly PURCHASES_USER_ID = 'test-purchases-user';

  /** Used in feedback repository integration tests. */
  static readonly FEEDBACK_USER_ID = 'test-feedback-user';

  /** Used in account deletion integration tests. */
  static readonly DELETED_USER_ID = 'test-deleted-user';

  // ── Controller test helpers ────────────────────────────────────────────────

  /**
   * Supertest auth header — pass to `.set(TestFactory.AUTH_HEADER)` on every
   * request that should be treated as authenticated.
   */
  static readonly AUTH_HEADER = {
    'x-test-uid': TestFactory.CONTROLLER_UID,
  } as const;

  // ── Auth user ──────────────────────────────────────────────────────────────

  /**
   * Builds the auth-user shape used by the auth repository and service tests.
   * Pass a custom `uid` for tests that need a specific value (e.g. 'test-uid'
   * in the service suite).
   */
  static authUser(
    uid = TestFactory.AUTH_USER_ID,
    overrides: Partial<{
      uid: string;
      email: string;
      displayName: string;
      emailVerified: boolean;
      picture: string;
    }> = {},
  ) {
    return {
      uid,
      email: 'test@gmail.com',
      displayName: 'Test User',
      emailVerified: false,
      picture: 'http://test_picture',
      ...overrides,
    };
  }

  // ── UserProfile ────────────────────────────────────────────────────────────

  /** Builds a full UserProfile for users repository tests. */
  static userProfile(overrides: Partial<UserProfile> = {}): UserProfile {
    return {
      displayName: 'Test User',
      email: 'test@example.com',
      picture: 'http://example.com/avatar.png',
      isPremium: false,
      emailVerified: true,
      createdAt: new Date(),
      credits: 100,
      ...overrides,
    };
  }

  // ── Purchases ──────────────────────────────────────────────────────────────

  /** Builds a 20-credit App Store purchase for the purchases tests. */
  static creditPurchase(
    overrides: Partial<CreditPurchase> = {},
  ): CreditPurchase {
    return {
      transactionId: '2000000123456789',
      uid: TestFactory.PURCHASES_USER_ID,
      productId: 'com.avatarstudio.credits.20',
      credits: 20,
      store: 'app_store',
      environment: 'production',
      ...overrides,
    };
  }

  /** Builds a RevenueCat webhook body (`{ api_version, event }`). */
  static revenueCatWebhookBody(event: Record<string, unknown> = {}) {
    return {
      api_version: '1.0',
      event: {
        id: 'event-1',
        type: 'NON_RENEWING_PURCHASE',
        app_user_id: TestFactory.CONTROLLER_UID,
        original_app_user_id: TestFactory.CONTROLLER_UID,
        aliases: [TestFactory.CONTROLLER_UID],
        product_id: 'com.avatarstudio.credits.60',
        transaction_id: '2000000999',
        store: 'APP_STORE',
        environment: 'PRODUCTION',
        ...event,
      },
    };
  }

  // ── Feedback ───────────────────────────────────────────────────────────────

  /** Builds feedback about a problem, with an address for the answer. */
  static feedback(overrides: Partial<Feedback> = {}): Feedback {
    return {
      userId: TestFactory.FEEDBACK_USER_ID,
      topic: 'problem',
      message: 'The saved picture is blurry.',
      email: 'name@example.com',
      appVersion: '1.0',
      build: '7',
      systemVersion: '26.1',
      deviceModel: 'iPhone16,1',
      ...overrides,
    };
  }

  // ── GeneratedImage ─────────────────────────────────────────────────────────

  /**
   * Builds a GeneratedImage.  Defaults to `new Date()` for `createdAt`.
   * Integration tests that need a Firestore server-timestamp sentinel should
   * pass `{ createdAt: FieldValue.serverTimestamp() }` as an override.
   */
  static generatedImage(
    userId = TestFactory.USER_ID,
    overrides: Partial<GeneratedImage> = {},
  ): GeneratedImage {
    return {
      url: 'https://storage.example.com/img.png',
      prompt: 'a cat',
      storagePath: `users/${userId}/generated-avatars/img.png`,
      extension: 'png',
      createdAt: new Date(),
      ...overrides,
    };
  }

  // ── Artwork ────────────────────────────────────────────────────────────────

  /** Builds the media of an artwork that is ready. */
  static artworkMedia(): ArtworkMedia {
    const file = (name: string) => ({
      path: `users/test/artworks/art-1/${name}`,
      url: `https://storage.example.com/${name}`,
      bytes: 1000,
    });
    return {
      picture: file('picture.jpg'),
      source: file('source.mp4'),
      preview: file('preview.mp4'),
      poster: file('poster.jpg'),
      pieces: [
        { ...file('main.gif'), id: 'main', width: 506, height: 800 },
        { ...file('side.gif'), id: 'side', width: 100, height: 800 },
        { ...file('featured.gif'), id: 'featured', width: 630, height: 945 },
      ],
    };
  }

  /** Builds a queued artwork that cost 6 credits. */
  static artwork(overrides: Partial<Artwork> = {}): Artwork {
    return {
      id: 'art-1',
      status: 'queued',
      prompt: 'A knight rests at a campfire. Smoke rises.',
      style: 'pixel',
      avatarId: null,
      price: 6,
      reservedOn: new Date().toISOString().slice(0, 10),
      failure: null,
      media: null,
      aiGenerated: true,
      generators: { picture: 'picture-model', video: 'video-model' },
      reported: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...overrides,
    };
  }

  // ── Album ──────────────────────────────────────────────────────────────────

  /**
   * Builds an `Omit<Album, 'id'>` payload — the shape expected by repository
   * write functions where Firestore auto-generates the document ID.
   */
  static albumData(
    userId = TestFactory.ALBUMS_USER_ID,
    overrides: Partial<Omit<Album, 'id'>> = {},
  ): Omit<Album, 'id'> {
    return {
      userId,
      name: 'My Album',
      avatarCount: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...overrides,
    };
  }

  /**
   * Builds a full `Album` (with a known `id`) for use in unit / controller
   * tests where the repository is mocked and IDs are predetermined.
   */
  static album(id = 'album-abc', overrides: Partial<Album> = {}): Album {
    return {
      id,
      userId: TestFactory.CONTROLLER_UID,
      name: 'My Album',
      avatarCount: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...overrides,
    };
  }

  // ── AlbumAvatar ────────────────────────────────────────────────────────────

  /**
   * Builds an `Omit<AlbumAvatar, 'id'>` payload for repository integration
   * tests (Firestore generates the document ID).
   */
  static albumAvatarData(
    overrides: Partial<Omit<AlbumAvatar, 'id'>> = {},
  ): Omit<AlbumAvatar, 'id'> {
    return {
      avatarId: 'source-avatar-id',
      url: 'https://example.com/avatar.png',
      prompt: 'a test avatar',
      extension: 'png',
      createdAt: new Date().toISOString(),
      ...overrides,
    };
  }

  /**
   * Builds a full `AlbumAvatar` (with a known `id`) for unit / controller
   * tests where the repository is mocked and IDs are predetermined.
   */
  static albumAvatar(
    id = 'avatar-doc-xyz',
    overrides: Partial<AlbumAvatar> = {},
  ): AlbumAvatar {
    return {
      id,
      avatarId: 'source-avatar-id',
      url: 'https://example.com/avatar.png',
      prompt: 'test prompt',
      extension: 'png',
      createdAt: new Date().toISOString(),
      ...overrides,
    };
  }
}
