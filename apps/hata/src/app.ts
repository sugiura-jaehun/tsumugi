import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import Fastify, { type FastifyInstance } from 'fastify';
import { config } from './config.js';
import { sql } from './db/client.js';
import { registerErrorHandler } from './errors.js';
import { registerOpenApi } from './openapi.js';
import { closeQueue } from './queue.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerFamilyRoutes } from './routes/family.js';
import { registerFileRoutes } from './routes/files.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerMediaRoutes } from './routes/media.js';
import { registerUploadRoutes } from './routes/uploads.js';

const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

export type BuildAppOptions = {
  logger?: boolean;
  registerShutdownHook?: boolean;
};

/**
 * Fastify アプリケーションインスタンスを構築し、全プラグインとドメインルートを登録する。
 * 起動処理（server.ts）と分離することで、ルーティング構成の見通しとテスト容易性を高める。
 */
export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const { logger = true, registerShutdownHook = true } = options;
  // 本番では同一ホスト上の Nginx (127.0.0.1) がリバースプロキシとなるため、
  // ループバック経由のみ X-Forwarded-For を信頼し、LAN 端末からの IP 偽装を防ぐ。
  const app = Fastify({
    logger,
    trustProxy: ['127.0.0.1/8', '::1/128'],
  });

  await app.register(cors, {
    origin: true,
    // @fastify/cors v11 の既定は GET/HEAD/POST のみのため、アップロード PUT と編集 PATCH・削除 DELETE を明示許可する。
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  await app.register(jwt, { secret: config.JWT_SECRET });
  await app.register(multipart, { limits: { fileSize: MAX_UPLOAD_BYTES } });

  // 写真・動画の直接 PUT アップロード時はメモリにバッファリングせずストリームのまま扱う。
  app.addContentTypeParser(/^(image|video)\//, (_request, stream, done) => done(null, stream));

  registerErrorHandler(app);
  await registerOpenApi(app);
  registerHealthRoutes(app);
  registerFileRoutes(app);
  registerAuthRoutes(app);
  registerFamilyRoutes(app);
  registerUploadRoutes(app);
  registerMediaRoutes(app);

  if (registerShutdownHook) {
    app.addHook('onClose', async () => {
      await closeQueue();
      await sql.end();
    });
  }

  return app;
}
