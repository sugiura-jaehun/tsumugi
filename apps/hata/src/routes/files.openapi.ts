import type { OpenApiPaths } from '../openapi.js';

/**
 * 署名付きファイル配信 API（routes/files.ts）の OpenAPI パス定義。
 */
export const filesOpenApiPaths: OpenApiPaths = {
  '/v1/files': {
    get: {
      tags: ['Files'],
      summary: '署名付き URL によるファイル配信（HTTP Byte Range 対応）',
      description:
        'HMAC-SHA256 署名付きトークン（15 分有効）を検証し、変換済み画像・動画を返します。動画シーク向けの単一バイトレンジ（`206` / `416`）に対応します。',
      parameters: [
        {
          name: 'token',
          in: 'query',
          required: true,
          description: 'メディア一覧・詳細 API が発行した署名付きダウンロードトークン',
          schema: { type: 'string', minLength: 1 },
        },
        {
          name: 'Range',
          in: 'header',
          required: false,
          description: '単一バイト範囲（例: `bytes=0-1048575`）',
          schema: { type: 'string', example: 'bytes=0-1023' },
        },
      ],
      responses: {
        '200': {
          description: 'ファイル全体',
          headers: {
            'Accept-Ranges': { schema: { type: 'string', example: 'bytes' } },
            'Cache-Control': { schema: { type: 'string', example: 'private, max-age=900' } },
          },
          content: {
            'image/jpeg': { schema: { type: 'string', format: 'binary' } },
            'video/mp4': { schema: { type: 'string', format: 'binary' } },
          },
        },
        '206': {
          description: '指定されたバイト範囲の部分データ',
          headers: {
            'Content-Range': { schema: { type: 'string', example: 'bytes 0-1023/20480' } },
          },
          content: {
            'image/jpeg': { schema: { type: 'string', format: 'binary' } },
            'video/mp4': { schema: { type: 'string', format: 'binary' } },
          },
        },
        '404': { $ref: '#/components/responses/NotFound' },
        '416': {
          description: '指定されたバイト範囲がファイルサイズ外',
          headers: {
            'Content-Range': { schema: { type: 'string', example: 'bytes */20480' } },
          },
        },
      },
    },
  },
};
