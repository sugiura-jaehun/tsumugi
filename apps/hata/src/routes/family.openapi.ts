import type { OpenApiPaths } from '../openapi.js';

/**
 * 家族管理・招待 API（routes/family.ts）の OpenAPI パス定義。
 */
export const familyOpenApiPaths: OpenApiPaths = {
  '/v1/family/members': {
    get: {
      tags: ['Family'],
      summary: '家族メンバー一覧取得（管理者専用）',
      description: '同一家族に所属するメンバーを管理者優先・参加順で返します。',
      security: [{ bearerAuth: [] }],
      responses: {
        '200': {
          description: 'メンバー一覧',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['members'],
                properties: {
                  members: {
                    type: 'array',
                    items: { $ref: '#/components/schemas/FamilyMember' },
                  },
                },
              },
            },
          },
        },
        '401': { $ref: '#/components/responses/Unauthorized' },
        '403': { $ref: '#/components/responses/Forbidden' },
      },
    },
  },

  '/v1/family/members/{id}': {
    patch: {
      tags: ['Family'],
      summary: '家族メンバー情報の更新（管理者専用）',
      description: '同一家族メンバーのメールアドレスまたはパスワード（いずれか 1 つ以上）を更新します。',
      security: [{ bearerAuth: [] }],
      parameters: [
        {
          name: 'id',
          in: 'path',
          required: true,
          description: '対象メンバーの UUID',
          schema: { type: 'string', format: 'uuid' },
        },
      ],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                email: { type: 'string', format: 'email' },
                password: { type: 'string', minLength: 8, maxLength: 128 },
              },
            },
          },
        },
      },
      responses: {
        '204': { description: '更新完了' },
        '400': { $ref: '#/components/responses/BadRequest' },
        '401': { $ref: '#/components/responses/Unauthorized' },
        '403': { $ref: '#/components/responses/Forbidden' },
        '404': { $ref: '#/components/responses/NotFound' },
        '409': { $ref: '#/components/responses/Conflict' },
      },
    },
  },

  '/v1/invites': {
    post: {
      tags: ['Family'],
      summary: '使い捨て招待コード発行（管理者専用）',
      description: '1〜168 時間有効な 8 文字の招待コードを発行します。DB には SHA-256 ハッシュのみ保存されます。',
      security: [{ bearerAuth: [] }],
      requestBody: {
        required: false,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                expiresInHours: {
                  type: 'integer',
                  minimum: 1,
                  maximum: 168,
                  default: 24,
                },
              },
            },
          },
        },
      },
      responses: {
        '201': {
          description: '招待コード発行完了',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/InviteResponse' },
            },
          },
        },
        '400': { $ref: '#/components/responses/BadRequest' },
        '401': { $ref: '#/components/responses/Unauthorized' },
        '403': { $ref: '#/components/responses/Forbidden' },
      },
    },
  },
};
