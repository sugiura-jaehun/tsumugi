import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { CursorPage, MediaDto, MediaStatus } from '@tsumugi/contracts';
import { requireUser } from '../auth.js';
import { sql } from '../db/client.js';
import { AppError } from '../errors.js';
import { createDownloadUrl, deleteObjectIfWritable } from '../storage.js';

const mediaIdParamsSchema = z.object({ id: z.uuid() });

const listMediaQuerySchema = z.object({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

type MediaRow = {
  id: string;
  kind: 'image' | 'video';
  status: MediaStatus;
  caption: string | null;
  created_at: Date;
  author_id: string;
  display_name: string;
  paired_video_key: string | null;
  processed_key: string | null;
  processed_paired_video_key: string | null;
  thumbnail_key: string | null;
};

/**
 * DB 行をクライアント向けの共有契約 DTO へ変換する。
 * 変換が完了した `ready` 状態に限り、15 分有効の署名付き URL を発行する。
 */
function toMediaDto(row: MediaRow): MediaDto {
  const isReady = row.status === 'ready';
  return {
    id: row.id,
    kind: row.paired_video_key ? 'livePhoto' : row.kind,
    status: row.status,
    caption: row.caption,
    createdAt: row.created_at.toISOString(),
    author: {
      id: row.author_id,
      name: row.display_name,
    },
    playbackUrl: isReady && row.processed_key ? createDownloadUrl(row.processed_key) : undefined,
    pairedVideoUrl:
      isReady && row.processed_paired_video_key
        ? createDownloadUrl(row.processed_paired_video_key)
        : undefined,
    thumbnailUri: isReady && row.thumbnail_key ? createDownloadUrl(row.thumbnail_key) : undefined,
  };
}

/**
 * メディア一覧（カーソルベースページネーション）と単体取得ルートを登録する。
 */
export function registerMediaRoutes(app: FastifyInstance): void {
  app.get('/v1/media/:id', { preHandler: requireUser }, async (request, reply) => {
    const { id } = mediaIdParamsSchema.parse(request.params);
    const [row] = await sql<MediaRow[]>`
      SELECT
        m.id, m.kind, m.status, m.caption, m.created_at, m.author_id,
        m.paired_video_key, m.processed_key, m.processed_paired_video_key, m.thumbnail_key,
        u.display_name
      FROM media m
      JOIN users u ON u.id = m.author_id
      WHERE m.id = ${id} AND m.family_id = ${request.user.familyId}
    `;
    if (!row) {
      return reply.code(404).send({ message: 'メディアが見つかりません。' });
    }

    return toMediaDto(row);
  });

  app.delete('/v1/media/:id', { preHandler: requireUser }, async (request, reply) => {
    const { id } = mediaIdParamsSchema.parse(request.params);

    type DeletableMediaRow = {
      id: string;
      author_id: string;
      original_key: string;
      paired_video_key: string | null;
      processed_key: string | null;
      processed_paired_video_key: string | null;
      thumbnail_key: string | null;
    };

    // weaver が変換トランザクションで行ロック中の場合、長時間待たせず 409 で即座に返す。
    const deleted = await sql.begin(async (tx) => {
      const db = tx as unknown as typeof sql;
      let target: DeletableMediaRow | undefined;

      try {
        [target] = await db<DeletableMediaRow[]>`
          SELECT
            id, author_id, original_key, paired_video_key,
            processed_key, processed_paired_video_key, thumbnail_key
          FROM media
          WHERE id = ${id} AND family_id = ${request.user.familyId}
          FOR UPDATE NOWAIT
        `;
      } catch (error) {
        if ((error as { code?: string } | undefined)?.code === '55P03') {
          throw new AppError(
            409,
            '変換処理中のため削除できません。完了後にもう一度お試しください。',
          );
        }
        throw error;
      }

      if (!target) {
        throw new AppError(404, 'メディアが見つかりません。');
      }

      if (request.user.role !== 'owner' && target.author_id !== request.user.sub) {
        throw new AppError(403, '自分が投稿した写真・動画のみ削除できます。');
      }

      await db`DELETE FROM media WHERE id = ${id} AND family_id = ${request.user.familyId}`;
      return target;
    });

    // DB 削除を確定してからストレージ上の実ファイルを片付ける（変換済み側は RO マウントならスキップ）。
    const keysToRemove = new Set(
      [
        deleted.original_key,
        deleted.paired_video_key,
        deleted.processed_key,
        deleted.processed_paired_video_key,
        deleted.thumbnail_key,
      ].filter((key): key is string => Boolean(key)),
    );

    for (const key of keysToRemove) {
      try {
        await deleteObjectIfWritable(key);
      } catch (error) {
        request.log.warn({ err: error, key, mediaId: id }, 'Failed to remove media file from storage');
      }
    }

    return reply.code(204).send();
  });

  app.get('/v1/media', { preHandler: requireUser }, async (request): Promise<CursorPage<MediaDto>> => {
    const query = listMediaQuerySchema.parse(request.query);
    const fetchLimit = query.limit + 1;

    let rows: MediaRow[];
    if (query.cursor) {
      // カーソルは必ず同一家族のレコードに限定し、存在しないカーソル時は空ページを返す。
      const [anchor] = await sql<{ created_at: Date }[]>`
        SELECT created_at
        FROM media
        WHERE id = ${query.cursor} AND family_id = ${request.user.familyId}
      `;
      if (!anchor) {
        return { items: [], nextCursor: null };
      }

      rows = await sql<MediaRow[]>`
        SELECT
          m.id, m.kind, m.status, m.caption, m.created_at, m.author_id,
          m.paired_video_key, m.processed_key, m.processed_paired_video_key, m.thumbnail_key,
          u.display_name
        FROM media m
        JOIN users u ON u.id = m.author_id
        WHERE m.family_id = ${request.user.familyId}
          AND (m.created_at, m.id) < (${anchor.created_at}, ${query.cursor})
        ORDER BY m.created_at DESC, m.id DESC
        LIMIT ${fetchLimit}
      `;
    } else {
      rows = await sql<MediaRow[]>`
        SELECT
          m.id, m.kind, m.status, m.caption, m.created_at, m.author_id,
          m.paired_video_key, m.processed_key, m.processed_paired_video_key, m.thumbnail_key,
          u.display_name
        FROM media m
        JOIN users u ON u.id = m.author_id
        WHERE m.family_id = ${request.user.familyId}
        ORDER BY m.created_at DESC, m.id DESC
        LIMIT ${fetchLimit}
      `;
    }

    const pageRows = rows.slice(0, query.limit);
    const hasMore = rows.length > query.limit;
    return {
      items: pageRows.map(toMediaDto),
      nextCursor: hasMore ? pageRows[pageRows.length - 1].id : null,
    };
  });
}
