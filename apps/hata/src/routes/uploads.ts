import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { InitiateUploadResponse } from '@tsumugi/contracts';
import { requireUser } from '../auth.js';
import { sql } from '../db/client.js';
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
function extractSafeExtension(fileName: string | undefined, fallback: string): string {
  if (!fileName || !fileName.includes('.')) return fallback;
  const sanitized = fileName.slice(fileName.lastIndexOf('.')).replace(/[^.a-zA-Z0-9]/g, '');
  return sanitized || fallback;
}

/**
 * 3 段階アップロード（メタデータ登録 → バイナリ PUT → 完了確定）ルートを登録する。
 *
 * 完了確定時にファイルサイズ整合性を検証したうえで status を `processing` に遷移させ、
 * PostgreSQL 上の永続ジョブとして weaver の変換対象に載せる。
 */
export function registerUploadRoutes(app: FastifyInstance): void {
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

    await sql`
      INSERT INTO media (
        id, family_id, author_id, kind, status, caption,
        original_key, mime_type, byte_size,
        paired_video_key, paired_video_mime_type, paired_video_byte_size
      )
      VALUES (
        ${id}, ${request.user.familyId}, ${request.user.sub}, ${kind}, 'uploading',
        ${body.caption ?? null}, ${originalKey}, ${body.contentType}, ${body.byteSize},
        ${pairedVideoKey}, ${body.pairedVideo?.contentType ?? null}, ${body.pairedVideo?.byteSize ?? null}
      )
    `;

    const response: InitiateUploadResponse = {
      mediaId: id,
      uploadUrl: createUploadUrl(id),
      pairedVideoUploadUrl: pairedVideoKey ? createUploadUrl(id, true) : undefined,
    };
    return reply.code(201).send(response);
  });

  app.put('/v1/uploads/:id/content', { preHandler: requireUser }, async (request, reply) => {
    const { id } = mediaIdParamsSchema.parse(request.params);
    const [media] = await sql<{ original_key: string; byte_size: string }[]>`
      SELECT original_key, byte_size
      FROM media
      WHERE id = ${id}
        AND family_id = ${request.user.familyId}
        AND author_id = ${request.user.sub}
        AND status = 'uploading'
    `;
    if (!media) {
      return reply.code(404).send({ message: 'アップロード待ちのメディアが見つかりません。' });
    }

    await storeObject(media.original_key, request.body as Readable, Number(media.byte_size));
    return reply.code(204).send();
  });

  app.put('/v1/uploads/:id/paired-content', { preHandler: requireUser }, async (request, reply) => {
    const { id } = mediaIdParamsSchema.parse(request.params);
    const [media] = await sql<{
      paired_video_key: string | null;
      paired_video_byte_size: string | null;
    }[]>`
      SELECT paired_video_key, paired_video_byte_size
      FROM media
      WHERE id = ${id}
        AND family_id = ${request.user.familyId}
        AND author_id = ${request.user.sub}
        AND status = 'uploading'
    `;
    if (!media?.paired_video_key || !media.paired_video_byte_size) {
      return reply.code(404).send({ message: 'アップロード待ちのLive Photoが見つかりません。' });
    }

    await storeObject(
      media.paired_video_key,
      request.body as Readable,
      Number(media.paired_video_byte_size),
    );
    return reply.code(204).send();
  });

  app.post('/v1/uploads/:id/complete', { preHandler: requireUser }, async (request, reply) => {
    const { id } = mediaIdParamsSchema.parse(request.params);
    const [media] = await sql<{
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
        AND family_id = ${request.user.familyId}
        AND author_id = ${request.user.sub}
        AND status = 'uploading'
    `;
    if (!media) {
      return reply.code(404).send({ message: 'アップロード待ちのメディアが見つかりません。' });
    }

    try {
      const original = await verifyObject(media.original_key);
      if (original.ContentLength !== Number(media.byte_size)) {
        return reply
          .code(409)
          .send({ message: 'アップロードされたファイルサイズが一致しません。' });
      }

      if (media.paired_video_key) {
        const pairedVideo = await verifyObject(media.paired_video_key);
        if (pairedVideo.ContentLength !== Number(media.paired_video_byte_size)) {
          return reply.code(409).send({ message: 'Live Photoの動画サイズが一致しません。' });
        }
      }
    } catch {
      return reply
        .code(409)
        .send({ message: 'ストレージへのアップロード完了を確認できません。' });
    }

    await sql`
      UPDATE media
      SET status = 'processing',
          conversion_attempts = 0,
          conversion_next_at = now(),
          updated_at = now()
      WHERE id = ${id} AND status = 'uploading'
    `;
    return reply.code(204).send();
  });
}
