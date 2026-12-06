import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { InitiateUploadResponse } from '@tsumugi/contracts';
import { requireUser } from '../auth.js';
import { sql } from '../db/client.js';
import { AppError } from '../errors.js';
import { createUploadUrl, storeObject, verifyObject } from '../storage.js';

const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

const mediaIdParamsSchema = z.object({ id: z.uuid() });

const pairedVideoSchema = z.object({
  fileName: z.string().min(1).max(240),
  contentType: z.string().regex(/^video\//),
  byteSize: z.number().int().positive().max(MAX_UPLOAD_BYTES),
});

const initiateUploadSchema = z
  .object({
    fileName: z.string().min(1).max(240),
    contentType: z.string().regex(/^(image|video)\//),
    byteSize: z.number().int().positive().max(MAX_UPLOAD_BYTES),
    caption: z.string().max(500).optional(),
    pairedVideo: pairedVideoSchema.optional(),
  })
  .refine((body) => !body.pairedVideo || body.contentType.startsWith('image/'), {
    message: 'Live Photoの静止画が必要です。',
  });

/**
 * 元のファイル名から安全な拡張子部分（英数字とドットのみ）を取り出す。
 */
export function extractSafeExtension(fileName: string | undefined, fallback: string): string {
  if (!fileName || !fileName.includes('.')) return fallback;
  const sanitized = fileName.slice(fileName.lastIndexOf('.')).replace(/[^.a-zA-Z0-9]/g, '');
  return sanitized || fallback;
}

export type UploadingMediaRecord = {
  id: string;
  kind: 'image' | 'video';
  original_key: string;
  byte_size: number;
  paired_video_key: string | null;
  paired_video_byte_size: number | null;
};

export type UploadRouteDeps = {
  insertUploadingMedia: (record: {
    id: string;
    familyId: string;
    authorId: string;
    kind: 'image' | 'video';
    caption: string | null;
    originalKey: string;
    contentType: string;
    byteSize: number;
    pairedVideoKey: string | null;
    pairedVideoContentType: string | null;
    pairedVideoByteSize: number | null;
  }) => Promise<void>;
  findUploadingMedia: (
    id: string,
    familyId: string,
    authorId: string,
  ) => Promise<UploadingMediaRecord | undefined>;
  markProcessing: (id: string) => Promise<void>;
  storeObject: (key: string, body: Readable, expectedSize: number) => Promise<void>;
  verifyObject: (key: string) => Promise<{ ContentLength: number }>;
};

const defaultDeps: UploadRouteDeps = {
  async insertUploadingMedia(record) {
    await sql`
      INSERT INTO media (
        id, family_id, author_id, kind, status, caption,
        original_key, mime_type, byte_size,
        paired_video_key, paired_video_mime_type, paired_video_byte_size
      )
      VALUES (
        ${record.id}, ${record.familyId}, ${record.authorId}, ${record.kind}, 'uploading',
        ${record.caption}, ${record.originalKey}, ${record.contentType}, ${record.byteSize},
        ${record.pairedVideoKey}, ${record.pairedVideoContentType}, ${record.pairedVideoByteSize}
      )
    `;
  },

  async findUploadingMedia(id, familyId, authorId) {
    const [row] = await sql<{
      id: string;
      kind: 'image' | 'video';
      original_key: string;
      byte_size: string;
      paired_video_key: string | null;
      paired_video_byte_size: string | null;
    }[]>`
      SELECT id, kind, original_key, byte_size, paired_video_key, paired_video_byte_size
      FROM media
      WHERE id = ${id}
        AND family_id = ${familyId}
        AND author_id = ${authorId}
        AND status = 'uploading'
    `;
    if (!row) return undefined;
    return {
      id: row.id,
      kind: row.kind,
      original_key: row.original_key,
      byte_size: Number(row.byte_size),
      paired_video_key: row.paired_video_key,
      paired_video_byte_size: row.paired_video_byte_size ? Number(row.paired_video_byte_size) : null,
    };
  },

  async markProcessing(id) {
    await sql`
      UPDATE media
      SET status = 'processing',
          conversion_attempts = 0,
          conversion_next_at = now(),
          updated_at = now()
      WHERE id = ${id} AND status = 'uploading'
    `;
  },

  storeObject: (key, body, expectedSize) => storeObject(key, body, expectedSize),
  verifyObject: (key) => verifyObject(key),
};

function requireBinaryStream(body: unknown): Readable {
  if (body && typeof body === 'object' && typeof (body as Readable).pipe === 'function') {
    return body as Readable;
  }
  throw new AppError(
    400,
    '画像または動画のバイナリストリーム（image/* または video/*）を送信してください。',
  );
}

/**
 * 3 段階アップロード（メタデータ登録 → バイナリ PUT → 完了確定）ルートを登録する。
 *
 * 完了確定時にファイルサイズ整合性を検証したうえで status を `processing` に遷移させ、
 * PostgreSQL 上の永続ジョブとして weaver の変換対象に載せる。
 */
export function registerUploadRoutes(
  app: FastifyInstance,
  overrides: Partial<UploadRouteDeps> = {},
): void {
  const deps: UploadRouteDeps = { ...defaultDeps, ...overrides };

  app.post('/v1/uploads', { preHandler: requireUser }, async (request, reply) => {
    const body = initiateUploadSchema.parse(request.body);
    const id = randomUUID();
    const kind = body.contentType.startsWith('video/') ? 'video' : 'image';

    const extension = extractSafeExtension(body.fileName, '');
    const originalKey = `${request.user.familyId}/original/${id}${extension}`;

    const pairedExtension = extractSafeExtension(body.pairedVideo?.fileName, '.mov');
    const pairedVideoKey = body.pairedVideo
      ? `${request.user.familyId}/live/${id}${pairedExtension}`
      : null;

    await deps.insertUploadingMedia({
      id,
      familyId: request.user.familyId,
      authorId: request.user.sub,
      kind,
      caption: body.caption ?? null,
      originalKey,
      contentType: body.contentType,
      byteSize: body.byteSize,
      pairedVideoKey,
      pairedVideoContentType: body.pairedVideo?.contentType ?? null,
      pairedVideoByteSize: body.pairedVideo?.byteSize ?? null,
    });

    const response: InitiateUploadResponse = {
      mediaId: id,
      uploadUrl: createUploadUrl(id),
      pairedVideoUploadUrl: pairedVideoKey ? createUploadUrl(id, true) : undefined,
    };
    return reply.code(201).send(response);
  });

  app.put('/v1/uploads/:id/content', { preHandler: requireUser }, async (request, reply) => {
    const { id } = mediaIdParamsSchema.parse(request.params);
    const media = await deps.findUploadingMedia(id, request.user.familyId, request.user.sub);
    if (!media) {
      return reply.code(404).send({ message: 'アップロード待ちのメディアが見つかりません。' });
    }

    await deps.storeObject(media.original_key, requireBinaryStream(request.body), media.byte_size);
    return reply.code(204).send();
  });

  app.put('/v1/uploads/:id/paired-content', { preHandler: requireUser }, async (request, reply) => {
    const { id } = mediaIdParamsSchema.parse(request.params);
    const media = await deps.findUploadingMedia(id, request.user.familyId, request.user.sub);
    if (!media?.paired_video_key || !media.paired_video_byte_size) {
      return reply.code(404).send({ message: 'アップロード待ちのLive Photoが見つかりません。' });
    }

    await deps.storeObject(
      media.paired_video_key,
      requireBinaryStream(request.body),
      media.paired_video_byte_size,
    );
    return reply.code(204).send();
  });

  app.post('/v1/uploads/:id/complete', { preHandler: requireUser }, async (request, reply) => {
    const { id } = mediaIdParamsSchema.parse(request.params);
    const media = await deps.findUploadingMedia(id, request.user.familyId, request.user.sub);
    if (!media) {
      return reply.code(404).send({ message: 'アップロード待ちのメディアが見つかりません。' });
    }

    try {
      const original = await deps.verifyObject(media.original_key);
      if (original.ContentLength !== media.byte_size) {
        return reply
          .code(409)
          .send({ message: 'アップロードされたファイルサイズが一致しません。' });
      }

      if (media.paired_video_key) {
        const pairedVideo = await deps.verifyObject(media.paired_video_key);
        if (pairedVideo.ContentLength !== media.paired_video_byte_size) {
          return reply.code(409).send({ message: 'Live Photoの動画サイズが一致しません。' });
        }
      }
    } catch {
      return reply
        .code(409)
        .send({ message: 'ストレージへのアップロード完了を確認できません。' });
    }

    await deps.markProcessing(id);
    return reply.code(204).send();
  });
}
