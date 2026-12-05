import type { OpenApiPaths } from '../openapi.js';

/**
 * ヘルスチェック API（routes/health.ts）の OpenAPI パス定義。
 */
export const healthOpenApiPaths: OpenApiPaths = {
  '/health': {
    get: {
      tags: ['Health'],
      summary: 'プロセス生存確認（Liveness）',
      description:
        'API プロセスが起動しているかを確認します。weaver の起動順序に依存しないよう、外部依存チェックは含みません。',
      responses: {
        '200': {
          description: '稼働中',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['status'],
                properties: {
                  status: { type: 'string', enum: ['ok'] },
                },
              },
            },
          },
        },
      },
    },
  },

  '/ready': {
    get: {
      tags: ['Health'],
      summary: '依存サービス込みの稼働診断（Readiness）',
      description:
        'PostgreSQL・Redis・原本/変換済みストレージ・weaver の生存時刻（45 秒以内）を並列検査します。',
      responses: {
        '200': {
          description: 'すべての依存サービスが正常',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ReadinessResponse' },
            },
          },
        },
        '503': {
          description: 'いずれかの依存サービスに異常またはタイムアウトあり',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ReadinessResponse' },
            },
          },
        },
      },
    },
  },
};
