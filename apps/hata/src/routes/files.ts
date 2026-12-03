import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { parseByteRange } from '../range.js';
import { openObject, readDownloadToken } from '../storage.js';

const fileQuerySchema = z.object({
  token: z.string().min(1),
});

export type FileRouteDeps = {
  readDownloadToken: (token: string) => string;
  openObject: typeof openObject;
};

const defaultDeps: FileRouteDeps = {
  readDownloadToken: (token) => readDownloadToken(token),
  openObject,
};

/**
 * 署名付き URL によるファイル配信ルートを登録する。
 *
 * 動画シークに対応するため HTTP Byte Range (`206 Partial Content` / `416`) を処理する。
 * 署名検証失敗・期限切れ・ファイル不在はいずれも 404 に統一し、存在有無の推測を防ぐ。
 */
export function registerFileRoutes(
  app: FastifyInstance,
  overrides: Partial<FileRouteDeps> = {},
): void {
  const deps: FileRouteDeps = { ...defaultDeps, ...overrides };

  app.get('/v1/files', async (request, reply) => {
    try {
      const { token } = fileQuerySchema.parse(request.query);
      const storageKey = deps.readDownloadToken(token);
      const object = await deps.openObject(storageKey);

      reply
        .header('Accept-Ranges', 'bytes')
        .header('Cache-Control', 'private, max-age=900');

      const rangeResult = parseByteRange(
        request.headers.range,
        object.size,
        Boolean(request.headers['if-range']),
      );

      if (rangeResult.kind === 'unsatisfiable') {
        return reply
          .code(416)
          .header('Content-Range', `bytes */${object.size}`)
          .send();
      }

      if (rangeResult.kind === 'partial') {
        const { start, end } = rangeResult;
        return reply
          .code(206)
          .type(object.contentType)
          .header('Content-Range', `bytes ${start}-${end}/${object.size}`)
          .header('Content-Length', end - start + 1)
          .send(object.stream(start, end));
      }

      return reply
        .type(object.contentType)
        .header('Content-Length', object.size)
        .send(object.stream());
    } catch {
      return reply
        .code(404)
        .send({ message: 'ファイルが見つからないか、URLの有効期限が切れています。' });
    }
  });
}
