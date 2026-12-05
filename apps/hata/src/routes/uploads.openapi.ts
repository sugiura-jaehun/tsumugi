import type { OpenApiPaths } from '../openapi.js';

/**
 * 3 段階アップロード API（routes/uploads.ts）の OpenAPI パス定義。
 */
export const uploadsOpenApiPaths: OpenApiPaths = {
  '/v1/uploads': {
    post: {
      tags: ['Uploads'],
      summary: 'アップロード開始（メタデータ登録）',
      description:
        'メディアのメタデータを `uploading` 状態で登録し、バイナリ送信先の URL を発行します。Live Photo の場合は `pairedVideo` を併せて指定します。',
      security: [{ bearerAuth: [] }],
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              required: ['fileName', 'contentType', 'byteSize'],
              properties: {
                fileName: { type: 'string', minLength: 1, maxLength: 240, example: 'IMG_0001.HEIC' },
                contentType: {
                  type: 'string',
                  pattern: '^(image|video)/',
                  example: 'image/heic',
                },
                byteSize: { type: 'integer', minimum: 1, maximum: 524288000, example: 2048000 },
                caption: { type: 'string', maxLength: 500 },
                pairedVideo: {
                  type: 'object',
                  description: 'Live Photo のペア動画メタデータ（本体が image/* の場合のみ指定可）',
                  required: ['fileName', 'contentType', 'byteSize'],
                  properties: {
                    fileName: { type: 'string', minLength: 1, maxLength: 240, example: 'IMG_0001.MOV' },
                    contentType: { type: 'string', pattern: '^video/', example: 'video/quicktime' },
                    byteSize: { type: 'integer', minimum: 1, maximum: 524288000, example: 1500000 },
                  },
                },
              },
            },
          },
        },
      },
      responses: {
        '201': {
          description: 'アップロード開始完了',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/InitiateUploadResponse' },
            },
          },
        },
        '400': { $ref: '#/components/responses/BadRequest' },
        '401': { $ref: '#/components/responses/Unauthorized' },
      },
    },
  },

  '/v1/uploads/{id}/content': {
    put: {
      tags: ['Uploads'],
      summary: '原本ファイル本体の送信',
      description:
        '写真または動画のバイナリをストリームのまま原本ストレージへ保存します。事前申告サイズと一致しない場合はエラーになります。',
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
      requestBody: {
        required: true,
        content: {
          'image/*': { schema: { type: 'string', format: 'binary' } },
          'video/*': { schema: { type: 'string', format: 'binary' } },
        },
      },
      responses: {
        '204': { description: '保存完了' },
        '400': { $ref: '#/components/responses/BadRequest' },
        '401': { $ref: '#/components/responses/Unauthorized' },
        '404': { $ref: '#/components/responses/NotFound' },
        '413': { $ref: '#/components/responses/PayloadTooLarge' },
      },
    },
  },

  '/v1/uploads/{id}/paired-content': {
    put: {
      tags: ['Uploads'],
      summary: 'Live Photo ペア動画の送信',
      description: 'Live Photo のペア動画バイナリをストリームのまま原本ストレージへ保存します。',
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
      requestBody: {
        required: true,
        content: {
          'video/*': { schema: { type: 'string', format: 'binary' } },
        },
      },
      responses: {
        '204': { description: '保存完了' },
        '400': { $ref: '#/components/responses/BadRequest' },
        '401': { $ref: '#/components/responses/Unauthorized' },
        '404': { $ref: '#/components/responses/NotFound' },
        '413': { $ref: '#/components/responses/PayloadTooLarge' },
      },
    },
  },

  '/v1/uploads/{id}/complete': {
    post: {
      tags: ['Uploads'],
      summary: 'アップロード完了確定（変換キュー投入）',
      description:
        '原本ファイル（および Live Photo のペア動画）の実バイト数を照合し、status を `processing` に遷移させて weaver の変換対象に載せます。',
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
        '204': { description: '完了確定（変換待ち登録済み）' },
        '400': { $ref: '#/components/responses/BadRequest' },
        '401': { $ref: '#/components/responses/Unauthorized' },
        '404': { $ref: '#/components/responses/NotFound' },
        '409': { $ref: '#/components/responses/Conflict' },
      },
    },
  },
};
