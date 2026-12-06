import swagger, { type FastifyDynamicSwaggerOptions } from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { FastifyInstance } from 'fastify';
import { config } from './config.js';
import { authOpenApiPaths } from './routes/auth.openapi.js';
import { familyOpenApiPaths } from './routes/family.openapi.js';
import { filesOpenApiPaths } from './routes/files.openapi.js';
import { healthOpenApiPaths } from './routes/health.openapi.js';
import { mediaOpenApiPaths } from './routes/media.openapi.js';
import { uploadsOpenApiPaths } from './routes/uploads.openapi.js';

export type OpenApiDocument = NonNullable<FastifyDynamicSwaggerOptions['openapi']>;
export type OpenApiPaths = Record<string, Record<string, unknown>>;

const errorJsonContent = {
  'application/json': {
    schema: { $ref: '#/components/schemas/ErrorResponse' },
  },
};

/**
 * 各ルートファイルの 1 対 1 OpenAPI 定義を集約し、完全な OpenAPI 3.1 ドキュメントを組み立てる。
 *
 * Fastify の実行時バリデーション（Zod の日本語メッセージやバイナリ PUT ストリーム）へ
 * 干渉させずに仕様書を保つため、ルート単位の *.openapi.ts を集約する構成を採用している。
 */
export function buildOpenApiDocument(): OpenApiDocument {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Tsumugi hata API',
      version: '0.1.0',
      description:
        '家庭内ネットワーク限定の写真・動画・Live Photo 共有アプリ「Tsumugi」のバックエンド API 仕様書。',
    },
    servers: [
      {
        url: config.API_PUBLIC_ENDPOINT,
        description: '現在の公開 API エンドポイント',
      },
    ],
    tags: [
      { name: 'Health', description: '稼働確認・依存サービス診断' },
      { name: 'Auth', description: 'ユーザー登録・ログイン・セッション確認' },
      { name: 'Family', description: '家族メンバー管理・招待コード発行（管理者専用）' },
      { name: 'Uploads', description: '3 段階アップロード（メタ登録 → 本体 PUT → 完了確定）' },
      { name: 'Media', description: 'メディア一覧・詳細・削除' },
      { name: 'Files', description: '署名付き URL によるファイル配信・HTTP Range 対応' },
    ],
    paths: {
      ...healthOpenApiPaths,
      ...authOpenApiPaths,
      ...familyOpenApiPaths,
      ...uploadsOpenApiPaths,
      ...mediaOpenApiPaths,
      ...filesOpenApiPaths,
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'ログインまたは新規登録で発行された JWT アクセストークン',
        },
      },
      schemas: {
        ErrorResponse: {
          type: 'object',
          required: ['message'],
          properties: {
            message: { type: 'string', example: '入力内容が正しくありません。' },
          },
        },
        ReadinessResponse: {
          type: 'object',
          required: ['status', 'checks'],
          properties: {
            status: { type: 'string', enum: ['ok', 'degraded'] },
            checks: {
              type: 'object',
              required: ['database', 'redis', 'storage', 'worker'],
              properties: {
                database: { type: 'boolean' },
                redis: { type: 'boolean' },
                storage: { type: 'boolean' },
                worker: { type: 'boolean' },
              },
            },
          },
        },
        UserRole: {
          type: 'string',
          enum: ['owner', 'member'],
        },
        UserProfile: {
          type: 'object',
          required: ['id', 'familyId', 'role'],
          properties: {
            id: { type: 'string', format: 'uuid' },
            familyId: { type: 'string', format: 'uuid' },
            role: { $ref: '#/components/schemas/UserRole' },
            displayName: { type: 'string' },
          },
        },
        AuthResponse: {
          type: 'object',
          required: ['accessToken', 'user'],
          properties: {
            accessToken: { type: 'string' },
            user: { $ref: '#/components/schemas/UserProfile' },
          },
        },
        FamilyMember: {
          type: 'object',
          required: ['id', 'name', 'email', 'role', 'joinedAt'],
          properties: {
            id: { type: 'string', format: 'uuid' },
            name: { type: 'string' },
            email: { type: 'string', format: 'email' },
            role: { $ref: '#/components/schemas/UserRole' },
            joinedAt: { type: 'string', format: 'date-time' },
          },
        },
        InviteResponse: {
          type: 'object',
          required: ['code', 'expiresInHours'],
          properties: {
            code: { type: 'string', example: 'ABCD2345' },
            expiresInHours: { type: 'integer', example: 24 },
          },
        },
        InitiateUploadResponse: {
          type: 'object',
          required: ['mediaId', 'uploadUrl'],
          properties: {
            mediaId: { type: 'string', format: 'uuid' },
            uploadUrl: { type: 'string', format: 'uri' },
            pairedVideoUploadUrl: { type: 'string', format: 'uri' },
          },
        },
        MediaDto: {
          type: 'object',
          required: ['id', 'kind', 'caption', 'createdAt', 'author', 'status'],
          properties: {
            id: { type: 'string', format: 'uuid' },
            kind: { type: 'string', enum: ['image', 'video', 'livePhoto'] },
            caption: { type: ['string', 'null'] },
            createdAt: { type: 'string', format: 'date-time' },
            author: {
              type: 'object',
              required: ['id', 'name'],
              properties: {
                id: { type: 'string', format: 'uuid' },
                name: { type: 'string' },
              },
            },
            status: { type: 'string', enum: ['uploading', 'processing', 'ready', 'failed'] },
            playbackUrl: { type: 'string', format: 'uri' },
            pairedVideoUrl: { type: 'string', format: 'uri' },
            thumbnailUri: { type: 'string', format: 'uri' },
          },
        },
      },
      responses: {
        BadRequest: { description: 'リクエスト形式・入力値エラー', content: errorJsonContent },
        Unauthorized: { description: '未認証または無効なセッション', content: errorJsonContent },
        Forbidden: { description: '権限不足または無効な招待コード', content: errorJsonContent },
        NotFound: { description: '対象リソースが見つからない', content: errorJsonContent },
        Conflict: { description: '重複・サイズ不一致・変換中ロック競合', content: errorJsonContent },
        PayloadTooLarge: { description: 'アップロードサイズが事前申告値を超過', content: errorJsonContent },
        TooManyRequests: {
          description: '短時間の試行回数超過（レート制限）',
          headers: {
            'Retry-After': {
              description: '再試行までの待機秒数',
              schema: { type: 'string', example: '60' },
            },
          },
          content: errorJsonContent,
        },
      },
    },
  };
}

/**
 * `@fastify/swagger` と `@fastify/swagger-ui` を登録し、`/docs`（UI）と `/docs/json`・`/docs/yaml` を公開する。
 */
export async function registerOpenApi(app: FastifyInstance): Promise<void> {
  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Tsumugi hata API',
        version: '0.1.0',
      },
    },
    transformObject: () => buildOpenApiDocument(),
  });

  await app.register(swaggerUi, {
    routePrefix: '/docs',
  });
}
