const spec = {
  openapi: '3.0.3',
  info: {
    title: 'Avatar App API',
    version: '1.0.0',
    description:
      'REST API for avatar generation, editing, and album management.',
  },
  servers: [{ url: '/api/v1' }],
  paths: {
    '/auth': {
      post: {
        tags: ['Auth'],
        summary: 'Initialize user profile',
        description:
          'Creates a Firestore user document on first sign-in. Idempotent — safe to call on every login.',
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  hadAccount: {
                    type: 'boolean',
                    description:
                      'True when this person deleted an earlier account. The new profile then starts with 0 credits.',
                  },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'User already exists',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/SuccessMessage' },
                example: {
                  success: true,
                  message: 'User profile already exists',
                },
              },
            },
          },
          '201': {
            description: 'New user profile created',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/SuccessMessage' },
                example: {
                  success: true,
                  message: 'User profile initialized successfully',
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },

    '/users/profile': {
      get: {
        tags: ['Users'],
        summary: 'Get authenticated user profile',
        security: [{ BearerAuth: [] }],
        responses: {
          '200': {
            description: 'User profile',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    data: { $ref: '#/components/schemas/UserProfile' },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
      patch: {
        tags: ['Users'],
        summary: 'Update display name',
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  displayName: { type: 'string', example: 'Jane Doe' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Profile updated',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    message: { type: 'string' },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
      delete: {
        tags: ['Users'],
        summary: 'Delete the account',
        description:
          'Deletes the profile, credits, generated avatars, albums, uploaded pictures, reports and the Firebase sign-in. Purchase records stay without the user ID. Safe to call again after a failure.',
        security: [{ BearerAuth: [] }],
        responses: {
          '200': {
            description: 'Account deleted',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/SuccessMessage' },
                example: {
                  success: true,
                  message: 'Account deleted successfully',
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },

    '/users/profile/image': {
      patch: {
        tags: ['Users'],
        summary: 'Upload profile picture',
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['picture'],
                properties: {
                  picture: {
                    type: 'string',
                    format: 'binary',
                    description: 'Image file (max 3 MB, images only)',
                  },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Picture uploaded',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    message: { type: 'string' },
                    picture: {
                      type: 'string',
                      example: 'https://storage.googleapis.com/...',
                    },
                  },
                },
              },
            },
          },
          '400': { $ref: '#/components/responses/BadRequest' },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '413': { $ref: '#/components/responses/FileTooLarge' },
        },
      },
    },

    '/avatars': {
      get: {
        tags: ['Avatars'],
        summary: 'List public avatar catalog',
        description:
          'Returns all avatars in the public catalog. No auth required.',
        responses: {
          '200': {
            description: 'Public avatars',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/GeneratedAvatar' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      post: {
        tags: ['Avatars'],
        summary: 'Generate a new avatar',
        description:
          "Checks the prompt against the blocked-term list, then takes 1 credit and generates the image with a Gemini image model (GEMINI_IMAGE_MODEL). The credit and the daily slot are refunded if generation or saving fails. If Gemini's safety filters block the request (422), the credit is refunded but the attempt still counts toward the daily limit. Each user can start at most DAILY_GENERATION_LIMIT generations per UTC day. Send an App Check token in X-Firebase-AppCheck; it is required when APP_CHECK_MODE is enforce.",
        security: [{ BearerAuth: [], AppCheck: [] }, { BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['prompt'],
                properties: {
                  prompt: {
                    type: 'string',
                    example: 'cyberpunk warrior with neon lights',
                  },
                  style: { $ref: '#/components/schemas/StyleTemplate' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Avatar generated',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    data: {
                      type: 'object',
                      properties: {
                        generatedAvatarUrls: {
                          type: 'array',
                          items: { type: 'string' },
                        },
                        avatars: {
                          type: 'array',
                          description:
                            'The new library entries, so clients can report one by id.',
                          items: {
                            type: 'object',
                            properties: {
                              id: { type: 'string' },
                              url: { type: 'string' },
                            },
                          },
                        },
                        remainingCredits: { type: 'integer' },
                        message: { type: 'string' },
                      },
                    },
                  },
                },
              },
            },
          },
          '400': { $ref: '#/components/responses/BadRequest' },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '403': { $ref: '#/components/responses/Forbidden' },
          '422': { $ref: '#/components/responses/ContentPolicy' },
          '429': { $ref: '#/components/responses/TooManyRequests' },
          '503': { $ref: '#/components/responses/ServiceUnavailable' },
        },
      },
    },

    '/avatars/library/{avatarId}/report': {
      post: {
        tags: ['Avatars'],
        summary: 'Report a generated avatar',
        description:
          'Files a report in the reports collection for review and marks the avatar as reported. A copy of the image is kept under reports/ in Cloud Storage.',
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'avatarId',
            in: 'path',
            required: true,
            schema: { type: 'string', example: 'Zx81kd02LmQ' },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['reason'],
                properties: {
                  reason: {
                    type: 'string',
                    enum: [
                      'sexual',
                      'violent',
                      'hateful',
                      'real_person_or_character',
                      'other',
                    ],
                  },
                  note: { type: 'string', maxLength: 500 },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Report filed',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    data: {
                      type: 'object',
                      properties: { reportId: { type: 'string' } },
                    },
                  },
                },
              },
            },
          },
          '400': { $ref: '#/components/responses/BadRequest' },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },

    '/avatars/library': {
      get: {
        tags: ['Avatars'],
        summary: "Get user's generated avatar library",
        security: [{ BearerAuth: [] }],
        responses: {
          '200': {
            description: 'User avatar library',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/GeneratedAvatar' },
                    },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },

    '/avatars/library/{filename}/download': {
      get: {
        tags: ['Avatars'],
        summary: "Download an avatar from the user's library",
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'filename',
            in: 'path',
            required: true,
            schema: { type: 'string', example: 'image-1234567890.png' },
          },
        ],
        responses: {
          '200': {
            description: 'Binary file stream',
            content: { 'application/octet-stream': {} },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },

    '/avatars/{filename}/download': {
      get: {
        tags: ['Avatars'],
        summary: 'Download a public avatar',
        parameters: [
          {
            name: 'filename',
            in: 'path',
            required: true,
            schema: { type: 'string', example: 'avatar-sample.png' },
          },
        ],
        responses: {
          '200': {
            description: 'Binary file stream',
            content: { 'application/octet-stream': {} },
          },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },

    '/avatars/save-edited': {
      post: {
        tags: ['Avatars'],
        summary: 'Save an edited avatar',
        description:
          'Uploads the edited image file and persists it as a new library entry. Deducts 1 credit. Optionally adds the result to an album.',
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['file', 'avatarId'],
                properties: {
                  file: {
                    type: 'string',
                    format: 'binary',
                    description: 'Edited image file (max 3 MB)',
                  },
                  avatarId: {
                    type: 'string',
                    description: 'ID of the original source avatar',
                  },
                  albumId: {
                    type: 'string',
                    description:
                      'If provided, also adds the result to this album',
                  },
                  preset: {
                    type: 'string',
                    enum: [
                      'grayscale',
                      'sepia',
                      'vintage',
                      'kodachrome',
                      'brownie',
                      'polaroid',
                      'blackwhite',
                      'invert',
                    ],
                  },
                  adjustments: {
                    type: 'string',
                    description: 'JSON-encoded adjustments object',
                    example: '{"brightness":0.8,"contrast":0.2}',
                  },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Edited avatar saved',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    data: {
                      type: 'object',
                      properties: {
                        avatar: {
                          $ref: '#/components/schemas/GeneratedAvatar',
                        },
                        remainingCredits: { type: 'integer' },
                      },
                    },
                  },
                },
              },
            },
          },
          '400': { $ref: '#/components/responses/BadRequest' },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
          '413': { $ref: '#/components/responses/FileTooLarge' },
        },
      },
    },

    '/albums': {
      get: {
        tags: ['Albums'],
        summary: "List user's albums",
        security: [{ BearerAuth: [] }],
        responses: {
          '200': {
            description: 'Album list',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    data: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/Album' },
                    },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
      post: {
        tags: ['Albums'],
        summary: 'Create an album',
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string', example: 'Summer Edits' },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Album created',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    data: { $ref: '#/components/schemas/Album' },
                  },
                },
              },
            },
          },
          '400': { $ref: '#/components/responses/BadRequest' },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },

    '/albums/{albumId}': {
      get: {
        tags: ['Albums'],
        summary: 'Get album with its avatars',
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'albumId',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: {
          '200': {
            description: 'Album metadata and avatars',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    data: {
                      type: 'object',
                      properties: {
                        albumMetadata: { $ref: '#/components/schemas/Album' },
                        avatars: {
                          type: 'array',
                          items: { $ref: '#/components/schemas/AlbumAvatar' },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
      patch: {
        tags: ['Albums'],
        summary: 'Update album metadata',
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'albumId',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  description: { type: 'string' },
                  coverImageUrl: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Album updated',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    data: { $ref: '#/components/schemas/Album' },
                  },
                },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
      delete: {
        tags: ['Albums'],
        summary: 'Delete an album and all its avatars',
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'albumId',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: {
          '200': {
            description: 'Album deleted',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/SuccessMessage' },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },

    '/albums/{albumId}/avatars': {
      post: {
        tags: ['Albums'],
        summary: 'Add an avatar to an album',
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'albumId',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['avatarId'],
                properties: {
                  avatarId: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Avatar added to album',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    data: { $ref: '#/components/schemas/AlbumAvatar' },
                  },
                },
              },
            },
          },
          '400': { $ref: '#/components/responses/BadRequest' },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },

    '/albums/{albumId}/avatars/{avatarDocId}/download': {
      get: {
        tags: ['Albums'],
        summary: 'Download an avatar from an album',
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'albumId',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
          {
            name: 'avatarDocId',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: {
          '200': {
            description: 'Binary file stream',
            content: { 'application/octet-stream': {} },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },

    '/albums/{albumId}/avatars/{avatarId}': {
      delete: {
        tags: ['Albums'],
        summary: 'Remove an avatar from an album',
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: 'albumId',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
          {
            name: 'avatarId',
            in: 'path',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: {
          '200': {
            description: 'Avatar removed',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/SuccessMessage' },
              },
            },
          },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
    },

    '/purchases/sync': {
      post: {
        tags: ['Purchases'],
        summary: 'Add the credits of a purchase the app just made',
        description:
          "Looks the store transaction up in RevenueCat and grants the credit pack's credits once per transaction. The purchase must belong to the signed-in user. Answers 404 until RevenueCat has recorded the purchase; RevenueCat's webhook grants it later either way. A refunded purchase is recorded and grants nothing.",
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['transactionId'],
                properties: {
                  transactionId: {
                    type: 'string',
                    description:
                      "The store's transaction ID, such as the App Store transaction ID the RevenueCat SDK returns.",
                    example: '2000000123456789',
                  },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description:
              'The balance after the purchase. granted is false when the purchase was already granted or was refunded.',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean' },
                    data: {
                      type: 'object',
                      properties: {
                        credits: { type: 'integer', example: 65 },
                        granted: { type: 'boolean' },
                      },
                    },
                  },
                },
              },
            },
          },
          '400': { $ref: '#/components/responses/BadRequest' },
          '401': { $ref: '#/components/responses/Unauthorized' },
          '403': { $ref: '#/components/responses/Forbidden' },
          '404': { $ref: '#/components/responses/NotFound' },
          '503': { $ref: '#/components/responses/ServiceUnavailable' },
        },
      },
    },

    '/webhooks/revenuecat': {
      post: {
        tags: ['Purchases'],
        summary: 'Receive RevenueCat webhook events',
        description:
          'Called by RevenueCat, with REVENUECAT_WEBHOOK_AUTH as the Authorization header. NON_RENEWING_PURCHASE grants a credit pack, CANCELLATION takes a refunded pack back (never below a balance of 0), and REFUND_REVERSED returns it. Other events and products are acknowledged and ignored. Errors answer 500 so RevenueCat retries.',
        security: [{ RevenueCatWebhook: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['event'],
                properties: {
                  api_version: { type: 'string', example: '1.0' },
                  event: {
                    type: 'object',
                    properties: {
                      id: { type: 'string' },
                      type: {
                        type: 'string',
                        example: 'NON_RENEWING_PURCHASE',
                      },
                      app_user_id: { type: 'string' },
                      aliases: { type: 'array', items: { type: 'string' } },
                      product_id: {
                        type: 'string',
                        example: 'com.avatarstudio.credits.60',
                      },
                      transaction_id: { type: 'string' },
                      store: { type: 'string', example: 'APP_STORE' },
                      environment: { type: 'string', example: 'PRODUCTION' },
                    },
                  },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Event handled or ignored',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { success: { type: 'boolean' } },
                },
              },
            },
          },
          '400': { $ref: '#/components/responses/BadRequest' },
          '401': { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },
  },
  components: {
    responses: {
      BadRequest: {
        description: 'Bad request',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ErrorResponse' },
          },
        },
      },
      Unauthorized: {
        description: 'Missing or invalid Firebase token',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ErrorResponse' },
          },
        },
      },
      NotFound: {
        description: 'Resource not found',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ErrorResponse' },
          },
        },
      },
      FileTooLarge: {
        description: 'File exceeds 3 MB limit',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ErrorResponse' },
          },
        },
      },
      Forbidden: {
        description:
          'Out of credits ("Insufficient credits.") or the account is blocked',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ErrorResponse' },
          },
        },
      },
      ContentPolicy: {
        description:
          'The prompt or the image was refused by the content rules (status ContentPolicyError)',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ErrorResponse' },
          },
        },
      },
      TooManyRequests: {
        description:
          'The daily generation limit is reached (status TooManyRequestsError)',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ErrorResponse' },
          },
        },
      },
      ServiceUnavailable: {
        description: 'The image provider failed or timed out; safe to retry',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ErrorResponse' },
          },
        },
      },
    },
    securitySchemes: {
      RevenueCatWebhook: {
        type: 'apiKey',
        in: 'header',
        name: 'Authorization',
        description:
          'The Authorization value set for the webhook in RevenueCat (REVENUECAT_WEBHOOK_AUTH).',
      },
      AppCheck: {
        type: 'apiKey',
        in: 'header',
        name: 'X-Firebase-AppCheck',
        description: 'Firebase App Check token from the client SDK.',
      },
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'Firebase ID Token',
        description: 'Firebase ID token obtained from the client SDK.',
      },
    },
    schemas: {
      UserProfile: {
        type: 'object',
        properties: {
          displayName: { type: 'string', example: 'John Doe' },
          email: { type: 'string', example: 'john@example.com' },
          picture: {
            type: 'string',
            example: 'https://storage.googleapis.com/...',
          },
          emailVerified: { type: 'boolean' },
          credits: { type: 'integer', example: 5 },
          isPremium: { type: 'boolean' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      GeneratedAvatar: {
        type: 'object',
        properties: {
          url: {
            type: 'string',
            example: 'https://storage.googleapis.com/...',
          },
          prompt: { type: 'string', example: 'anime ninja warrior' },
          storagePath: {
            type: 'string',
            example: 'users/uid123/generated-avatars/image-123.png',
          },
          extension: { type: 'string', enum: ['png', 'jpg', 'webp'] },
          createdAt: { type: 'string', format: 'date-time' },
          adjustments: {
            type: 'object',
            additionalProperties: { type: 'number' },
            example: { brightness: 0.8, contrast: 0.2 },
          },
          preset: { allOf: [{ $ref: '#/components/schemas/PresetType' }] },
          aiGenerated: {
            type: 'boolean',
            description: 'True for images made by an AI model.',
          },
          generator: { type: 'string', example: 'gpt-image-2.6-flare' },
          style: { $ref: '#/components/schemas/StyleTemplate' },
        },
      },
      Album: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          userId: { type: 'string' },
          name: { type: 'string', example: 'My Favourites' },
          description: { type: 'string' },
          coverImageUrl: { type: 'string' },
          avatarCount: { type: 'integer' },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      AlbumAvatar: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          avatarId: { type: 'string' },
          url: {
            type: 'string',
            example: 'https://storage.googleapis.com/...',
          },
          prompt: { type: 'string' },
          extension: { type: 'string' },
          createdAt: { type: 'string', format: 'date-time' },
          adjustments: {
            type: 'object',
            additionalProperties: { type: 'number' },
          },
          preset: { allOf: [{ $ref: '#/components/schemas/PresetType' }] },
        },
      },
      PresetType: {
        type: 'string',
        enum: [
          'grayscale',
          'sepia',
          'vintage',
          'kodachrome',
          'brownie',
          'polaroid',
          'blackwhite',
          'invert',
        ],
      },
      StyleTemplate: {
        type: 'string',
        enum: [
          'none',
          'anime',
          'simpsons',
          'soviet',
          'oilPainting',
          'toon',
          'pixel',
          'darkFantasy',
          'neon',
        ],
      },
      SuccessMessage: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          message: { type: 'string' },
        },
      },
      ErrorResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          status: { type: 'string', example: 'BadRequestError' },
          message: { type: 'string', example: 'prompt is required' },
        },
      },
    },
  },
};

export default spec;
