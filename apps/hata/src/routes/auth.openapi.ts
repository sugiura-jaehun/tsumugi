import type { OpenApiPaths } from '../openapi.js';

/**
 * 認証 API（routes/auth.ts）の OpenAPI パス定義。
 */
export const authOpenApiPaths: OpenApiPaths = {
  '/v1/auth/register': {
    post: {
      tags: ['Auth'],
      summary: '新規ユーザー登録',
      description:
        '最初の登録者は招待コード不要で家族管理者（owner）になります。2 人目以降は使い捨て招待コードが必須となり、同一トランザクション内で原子的に消費されます。',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['email', 'password'],
              properties: {
                email: { type: 'string', format: 'email', example: 'family@example.com' },
                password: { type: 'string', minLength: 8, maxLength: 128, example: 'password1234' },
                displayName: { type: 'string', minLength: 1, maxLength: 80, example: 'お父さん' },
                inviteCode: {
                  type: 'string',
                  minLength: 1,
                  description: '2 人目以降の登録時に必要な 8 文字の招待コード',
                  example: 'ABCD2345',
                },
              },
            },
          },
        },
      },
      responses: {
        '201': {
          description: '登録成功・JWT 発行',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/AuthResponse' },
            },
          },
        },
        '400': { $ref: '#/components/responses/BadRequest' },
        '403': { $ref: '#/components/responses/Forbidden' },
        '409': { $ref: '#/components/responses/Conflict' },
        '429': { $ref: '#/components/responses/TooManyRequests' },
      },
    },
  },

  '/v1/auth/login': {
    post: {
      tags: ['Auth'],
      summary: 'ログイン',
      description: 'メールアドレスとパスワードを検証し、7 日間有効な JWT を発行します。',
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['email', 'password'],
              properties: {
                email: { type: 'string', format: 'email', example: 'family@example.com' },
                password: { type: 'string', minLength: 8, maxLength: 128, example: 'password1234' },
              },
            },
          },
        },
      },
      responses: {
        '200': {
          description: 'ログイン成功',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/AuthResponse' },
            },
          },
        },
        '400': { $ref: '#/components/responses/BadRequest' },
        '401': { $ref: '#/components/responses/Unauthorized' },
        '429': { $ref: '#/components/responses/TooManyRequests' },
      },
    },
  },

  '/v1/me': {
    get: {
      tags: ['Auth'],
      summary: 'ログイン中ユーザーのプロフィール取得',
      security: [{ bearerAuth: [] }],
      responses: {
        '200': {
          description: '認証済みユーザー情報',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/UserProfile' },
            },
          },
        },
        '401': { $ref: '#/components/responses/Unauthorized' },
      },
    },
  },
};
