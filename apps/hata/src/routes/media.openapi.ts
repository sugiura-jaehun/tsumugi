import type { OpenApiPaths } from '../openapi.js';

/**
 * メディア一覧・詳細・削除 API（routes/media.ts）の OpenAPI パス定義。
 */
export const mediaOpenApiPaths: OpenApiPaths = {
  '/v1/media': {
    get: {
      tags: ['Media'],
      summary: 'メディア一覧取得（カーソルベースページネーション）',
      description:
        '同一家族のメディアを作成日時の降順で返します。変換完了済み（`ready`）の項目にのみ 15 分有効の署名付き URL を付与します。',
      security: [{ bearerAuth: [] }],
      parameters: [
        {
          name: 'cursor',
          in: 'query',
          required: false,
          description: '前ページの末尾メディア UUID',
          schema: { type: 'string', format: 'uuid' },
        },
        {
          name: 'limit',
          in: 'query',
          required: false,
          description: '1 ページの取得件数（1〜50、既定 20）',
          schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
        },
      ],
      responses: {
        '200': {
          description: 'メディアページ',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['items', 'nextCursor'],
                properties: {
                  items: {
                    type: 'array',
                    items: { $ref: '#/components/schemas/MediaDto' },
                  },
                  nextCursor: {
                    type: ['string', 'null'],
                    format: 'uuid',
                  },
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

  '/v1/media/{id}': {
    get: {
      tags: ['Media'],
      summary: 'メディア単体取得',
      description: '同一家族に属する指定 ID のメディア状態・閲覧用署名 URL を取得します。',
      security: [{ bearerAuth: [] }],
      parameters: [
        {
          name: 'id',
          in: 'path',
          required: true,
          description: 'メディア UUID',
          schema: { type: 'string', format: 'uuid' },
        },
      ],
      responses: {
        '200': {
          description: 'メディア詳細',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/MediaDto' },
            },
          },
        },
        '400': { $ref: '#/components/responses/BadRequest' },
        '401': { $ref: '#/components/responses/Unauthorized' },
        '404': { $ref: '#/components/responses/NotFound' },
      },
    },

    delete: {
      tags: ['Media'],
      summary: 'メディア削除（変換失敗・未完了含む）',
      description:
        '投稿者本人または家族管理者（owner）のみ削除できます。weaver が変換処理で行ロック中の場合は 409 を返します。',
      security: [{ bearerAuth: [] }],
      parameters: [
        {
          name: 'id',
          in: 'path',
          required: true,
          description: 'メディア UUID',
          schema: { type: 'string', format: 'uuid' },
        },
      ],
      responses: {
        '204': { description: '削除完了' },
        '400': { $ref: '#/components/responses/BadRequest' },
        '401': { $ref: '#/components/responses/Unauthorized' },
        '403': { $ref: '#/components/responses/Forbidden' },
        '404': { $ref: '#/components/responses/NotFound' },
        '409': { $ref: '#/components/responses/Conflict' },
      },
    },
  },
};
