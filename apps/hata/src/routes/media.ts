import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { CursorPage, MediaDto, MediaStatus, UserRole } from '@tsumugi/contracts';
import { requireUser } from '../auth.js';
import { sql } from '../db/client.js';
import { AppError } from '../errors.js';
import { createDownloadUrl, deleteObjectIfWritable } from '../storage.js';

const mediaIdParamsSchema = z.object({ id: z.uuid() });

const listMediaQuerySchema = z.object({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type MediaRow = {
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

export type DeletableMediaRow = {
  id: string;
  author_id: string;
  original_key: string;
  paired_video_key: string | null;
  processed_key: string | null;
  processed_paired_video_key: string | null;
  thumbnail_key: string | null;
};

export type MediaRouteDeps = {
  findById: (id: string, familyId: string) => Promise<MediaRow | undefined>;
  findCursorTimestamp: (cursorId: string, familyId: string) => Promise<Date | undefined>;
  listByFamily: (params: {
    familyId: string;
    anchor?: { createdAt: Date; id: string };
    fetchLimit: number;
  }) => Promise<MediaRow[]>;
  deleteAuthorizedMedia: (params: {
    id: string;
    familyId: string;
    requesterId: string;
    requesterRole: UserRole;
  }) => Promise<DeletableMediaRow>;
  deleteObjectIfWritable: (key: string) => Promise<boolean>;
};

const defaultDeps: MediaRouteDeps = {
  async findById(id, familyId) {
    const [row] = await sql<MediaRow[]>`
      SELECT
        m.id, m.kind, m.status, m.caption, m.created_at, m.author_id,
        m.paired_video_key, m.processed_key, m.processed_paired_video_key, m.thumbnail_key,
        u.display_name
      FROM media m
      JOIN users u ON u.id = m.author_id
      WHERE m.id = ${id} AND m.family_id = ${familyId}
    `;
    return row;
  },

  async findCursorTimestamp(cursorId, familyId) {
    const [anchor] = await sql<{ created_at: Date }[]>`
      SELECT created_at
      FROM media
      WHERE id = ${cursorId} AND family_id = ${familyId}
    `;
    return anchor?.created_at;
  },

  async listByFamily({ familyId, anchor, fetchLimit }) {
    if (anchor) {
      return sql<MediaRow[]>`
        SELECT
          m.id, m.kind, m.status, m.caption, m.created_at, m.author_id,
          m.paired_video_key, m.processed_key, m.processed_paired_video_key, m.thumbnail_key,
          u.display_name
        FROM media m
        JOIN users u ON u.id = m.author_id
        WHERE m.family_id = ${familyId}
          AND (m.created_at, m.id) < (${anchor.createdAt}, ${anchor.id})
        ORDER BY m.created_at DESC, m.id DESC
        LIMIT ${fetchLimit}
      `;
    }
    return sql<MediaRow[]>`
      SELECT
        m.id, m.kind, m.status, m.caption, m.created_at, m.author_id,
        m.paired_video_key, m.processed_key, m.processed_paired_video_key, m.thumbnail_key,
        u.display_name
      FROM media m
      JOIN users u ON u.id = m.author_id
      WHERE m.family_id = ${familyId}
      ORDER BY m.created_at DESC, m.id DESC
      LIMIT ${fetchLimit}
    `;
  },

  async deleteAuthorizedMedia({ id, familyId, requesterId, requesterRole }) {
    // weaver が変換トランザクションで行ロック中の場合、長時間待たせず 409 で即座に返す。
    return sql.begin(async (tx) => {
      const db = tx as unknown as typeof sql;
      let target: DeletableMediaRow | undefined;

      try {
        [target] = await db<DeletableMediaRow[]>`
          SELECT
            id, author_id, original_key, paired_video_key,
            processed_key, processed_paired_video_key, thumbnail_key
          FROM media
          WHERE id = ${id} AND family_id = ${familyId}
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

      if (requesterRole !== 'owner' && target.author_id !== requesterId) {
        throw new AppError(403, '自分が投稿した写真・動画のみ削除できます。');
      }

      await db`DELETE FROM media WHERE id = ${id} AND family_id = ${familyId}`;
      return target;
    });
  },

  deleteObjectIfWritable: (key) => deleteObjectIfWritable(key),
};

function tryCreateDownloadUrl(key: string | null): string | undefined {
  if (!key) return undefined;
  try {
    return createDownloadUrl(key);
  } catch {
    // 旧構成の未移行データ（original/ を指すキー等）が混在していても一覧取得全体を 400 で落とさない。
    return undefined;
  }
}

/**
 * DB 行をクライアント向けの共有契約 DTO へ変換する。
 * 変換が完了した `ready` 状態かつ変換済みカテゴリのキーに限り、15 分有効の署名付き URL を発行する。
 */
export function toMediaDto(row: MediaRow): MediaDto {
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
    playbackUrl: isReady ? tryCreateDownloadUrl(row.processed_key) : undefined,
    pairedVideoUrl: isReady ? tryCreateDownloadUrl(row.processed_paired_video_key) : undefined,
    thumbnailUri: isReady ? tryCreateDownloadUrl(row.thumbnail_key) : undefined,
  };
}

/**
 * メディア一覧（カーソルベースページネーション）・単体取得・削除ルートを登録する。
 */
export function registerMediaRoutes(
  app: FastifyInstance,
  overrides: Partial<MediaRouteDeps> = {},
): void {
  const deps: MediaRouteDeps = { ...defaultDeps, ...overrides };

  app.get('/v1/media/:id', { preHandler: requireUser }, async (request, reply) => {
    const { id } = mediaIdParamsSchema.parse(request.params);
    const row = await deps.findById(id, request.user.familyId);
    if (!row) {
      return reply.code(404).send({ message: 'メディアが見つかりません。' });
    }

    return toMediaDto(row);
  });

  app.delete('/v1/media/:id', { preHandler: requireUser }, async (request, reply) => {
    const { id } = mediaIdParamsSchema.parse(request.params);

    const deleted = await deps.deleteAuthorizedMedia({
      id,
      familyId: request.user.familyId,
      requesterId: request.user.sub,
      requesterRole: request.user.role,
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
        await deps.deleteObjectIfWritable(key);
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
      const anchorCreatedAt = await deps.findCursorTimestamp(query.cursor, request.user.familyId);
      if (!anchorCreatedAt) {
        return { items: [], nextCursor: null };
      }

      rows = await deps.listByFamily({
        familyId: request.user.familyId,
        anchor: { createdAt: anchorCreatedAt, id: query.cursor },
        fetchLimit,
      });
    } else {
      rows = await deps.listByFamily({
        familyId: request.user.familyId,
        fetchLimit,
      });
    }

    const pageRows = rows.slice(0, query.limit);
    const hasMore = rows.length > query.limit;
    return {
      items: pageRows.map(toMediaDto),
      nextCursor: hasMore ? pageRows[pageRows.length - 1].id : null,
    };
  });
}
