import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import jwt from '@fastify/jwt';
import Fastify from 'fastify';
import { newId } from '../auth.js';
import { AppError, registerErrorHandler } from '../errors.js';
import {
  registerMediaRoutes,
  toMediaDto,
  type DeletableMediaRow,
  type MediaRow,
} from './media.js';

describe('メディア一覧・詳細・削除 API（routes/media）', () => {
  async function createMediaTestApp() {
    const familyId = newId();
    const otherFamilyId = newId();
    const ownerId = newId();
    const memberAId = newId();
    const memberBId = newId();

    const readyId = newId();
    const failedId = newId();
    const lockedId = newId();
    const otherFamilyMediaId = newId();

    type StoredMedia = MediaRow & {
      familyId: string;
      original_key: string;
      locked?: boolean;
    };

    const items = new Map<string, StoredMedia>([
      [
        readyId,
        {
          id: readyId,
          familyId,
          kind: 'image',
          status: 'ready',
          caption: '公園の写真',
          created_at: new Date('2026-03-03T10:00:00Z'),
          author_id: memberAId,
          display_name: 'メンバーA',
          original_key: `${familyId}/original/${readyId}.heic`,
          paired_video_key: `${familyId}/live/${readyId}.mov`,
          processed_key: `${familyId}/processed/${readyId}.jpg`,
          processed_paired_video_key: `${familyId}/processed/${readyId}.live.mp4`,
          thumbnail_key: `${familyId}/thumbnails/${readyId}.jpg`,
        },
      ],
      [
        failedId,
        {
          id: failedId,
          familyId,
          kind: 'video',
          status: 'failed',
          caption: null,
          created_at: new Date('2026-03-02T10:00:00Z'),
          author_id: memberAId,
          display_name: 'メンバーA',
          original_key: `${familyId}/original/${failedId}.mov`,
          paired_video_key: null,
          processed_key: `${familyId}/processed/${failedId}.mp4`,
          processed_paired_video_key: null,
          thumbnail_key: `${familyId}/thumbnails/${failedId}.jpg`,
        },
      ],
      [
        lockedId,
        {
          id: lockedId,
          familyId,
          kind: 'video',
          status: 'processing',
          caption: null,
          created_at: new Date('2026-03-01T10:00:00Z'),
          author_id: memberAId,
          display_name: 'メンバーA',
          original_key: `${familyId}/original/${lockedId}.mov`,
          paired_video_key: null,
          processed_key: null,
          processed_paired_video_key: null,
          thumbnail_key: null,
          locked: true,
        },
      ],
      [
        otherFamilyMediaId,
        {
          id: otherFamilyMediaId,
          familyId: otherFamilyId,
          kind: 'image',
          status: 'ready',
          caption: '別家族',
          created_at: new Date('2026-03-04T10:00:00Z'),
          author_id: newId(),
          display_name: '他人',
          original_key: `${otherFamilyId}/original/${otherFamilyMediaId}.jpg`,
          paired_video_key: null,
          processed_key: `${otherFamilyId}/processed/${otherFamilyMediaId}.jpg`,
          processed_paired_video_key: null,
          thumbnail_key: `${otherFamilyId}/thumbnails/${otherFamilyMediaId}.jpg`,
        },
      ],
    ]);

    const removedKeys: string[] = [];

    const app = Fastify({ logger: false });
    await app.register(jwt, { secret: 'media-route-unit-test-secret-value' });
    registerErrorHandler(app);

    registerMediaRoutes(app, {
      async findById(id, targetFamilyId) {
        const item = items.get(id);
        return item?.familyId === targetFamilyId ? item : undefined;
      },
      async findCursorTimestamp(cursorId, targetFamilyId) {
        const item = items.get(cursorId);
        return item?.familyId === targetFamilyId ? item.created_at : undefined;
      },
      async listByFamily({ familyId: targetFamilyId, anchor, fetchLimit }) {
        const sorted = [...items.values()]
          .filter((item) => item.familyId === targetFamilyId)
          .sort((a, b) => b.created_at.getTime() - a.created_at.getTime());

        const filtered = anchor
          ? sorted.filter((item) => item.created_at.getTime() < anchor.createdAt.getTime())
          : sorted;

        return filtered.slice(0, fetchLimit);
      },
      async deleteAuthorizedMedia({ id, familyId: targetFamilyId, requesterId, requesterRole }) {
        const target = items.get(id);
        if (!target || target.familyId !== targetFamilyId) {
          throw new AppError(404, 'メディアが見つかりません。');
        }
        if (target.locked) {
          throw new AppError(
            409,
            '変換処理中のため削除できません。完了後にもう一度お試しください。',
          );
        }
        if (requesterRole !== 'owner' && target.author_id !== requesterId) {
          throw new AppError(403, '自分が投稿した写真・動画のみ削除できます。');
        }
        items.delete(id);
        const deleted: DeletableMediaRow = {
          id: target.id,
          author_id: target.author_id,
          original_key: target.original_key,
          paired_video_key: target.paired_video_key,
          processed_key: target.processed_key,
          processed_paired_video_key: target.processed_paired_video_key,
          thumbnail_key: target.thumbnail_key,
        };
        return deleted;
      },
      async deleteObjectIfWritable(key) {
        removedKeys.push(key);
        return true;
      },
    });

    const ownerToken = app.jwt.sign({ sub: ownerId, familyId, role: 'owner' });
    const memberAToken = app.jwt.sign({ sub: memberAId, familyId, role: 'member' });
    const memberBToken = app.jwt.sign({ sub: memberBId, familyId, role: 'member' });

    return {
      app,
      ownerToken,
      memberAToken,
      memberBToken,
      readyId,
      failedId,
      lockedId,
      otherFamilyMediaId,
      removedKeys,
    };
  }

  it('GET /v1/media/:id は ready の Live Photo に署名 URL を付与し、failed には URL を公開しない', async () => {
    // Given: ready の Live Photo、failed の動画、および別家族のメディアが存在する状態
    const { app, memberAToken, readyId, failedId, otherFamilyMediaId } =
      await createMediaTestApp();

    try {
      // When: 同一家族の ready / failed メディアと別家族のメディアをそれぞれ単体取得する
      const ready = await app.inject({
        method: 'GET',
        url: `/v1/media/${readyId}`,
        headers: { authorization: `Bearer ${memberAToken}` },
      });
      const failed = await app.inject({
        method: 'GET',
        url: `/v1/media/${failedId}`,
        headers: { authorization: `Bearer ${memberAToken}` },
      });
      const other = await app.inject({
        method: 'GET',
        url: `/v1/media/${otherFamilyMediaId}`,
        headers: { authorization: `Bearer ${memberAToken}` },
      });

      // Then: ready のみに署名 URL が付与され、failed は URL なし、別家族は 404 になる
      assert.equal(ready.statusCode, 200);
      assert.equal(ready.json().kind, 'livePhoto');
      assert.ok(ready.json().playbackUrl);
      assert.ok(ready.json().pairedVideoUrl);
      assert.ok(ready.json().thumbnailUri);

      assert.equal(failed.statusCode, 200);
      assert.equal(failed.json().playbackUrl, undefined);
      assert.equal(failed.json().thumbnailUri, undefined);

      assert.equal(other.statusCode, 404);
    } finally {
      await app.close();
    }
  });

  it('GET /v1/media はカーソルベースで次ページを返し、他家族のカーソル指定時は空ページを返す', async () => {
    // Given: 同一家族に複数件のメディアと別家族のメディア ID が存在する状態
    const { app, memberAToken, readyId, failedId, otherFamilyMediaId } =
      await createMediaTestApp();

    try {
      // When: limit=1 で 1 ページ目・次カーソル指定の 2 ページ目・他家族カーソル指定を順に取得する
      const firstPage = await app.inject({
        method: 'GET',
        url: '/v1/media?limit=1',
        headers: { authorization: `Bearer ${memberAToken}` },
      });
      const secondPage = await app.inject({
        method: 'GET',
        url: `/v1/media?limit=1&cursor=${readyId}`,
        headers: { authorization: `Bearer ${memberAToken}` },
      });
      const crossFamilyCursor = await app.inject({
        method: 'GET',
        url: `/v1/media?cursor=${otherFamilyMediaId}`,
        headers: { authorization: `Bearer ${memberAToken}` },
      });

      // Then: 新しい順にページングされ、他家族のカーソル ID ではデータ漏えいなく空ページが返る
      assert.equal(firstPage.statusCode, 200);
      assert.equal(firstPage.json().items.length, 1);
      assert.equal(firstPage.json().items[0].id, readyId);
      assert.equal(firstPage.json().nextCursor, readyId);

      assert.equal(secondPage.statusCode, 200);
      assert.equal(secondPage.json().items[0].id, failedId);

      assert.equal(crossFamilyCursor.statusCode, 200);
      assert.deepEqual(crossFamilyCursor.json(), { items: [], nextCursor: null });
    } finally {
      await app.close();
    }
  });

  it('DELETE /v1/media/:id は投稿者本人が変換失敗メディアを削除でき、関連ファイル削除も実行する', async () => {
    // Given: メンバーA本人が投稿した変換失敗 (failed) 状態の動画メディア
    const { app, memberAToken, failedId, removedKeys } = await createMediaTestApp();

    try {
      // When: 投稿者本人のトークンで DELETE /v1/media/:id を呼び出す
      const response = await app.inject({
        method: 'DELETE',
        url: `/v1/media/${failedId}`,
        headers: { authorization: `Bearer ${memberAToken}` },
      });

      // Then: 204 No Content となり、原本を含む関連ストレージキーの削除が実行される
      assert.equal(response.statusCode, 204);
      assert.ok(removedKeys.some((k) => k.includes(`/original/${failedId}.mov`)));
    } finally {
      await app.close();
    }
  });

  it('DELETE /v1/media/:id は管理者が他メンバーの投稿を削除できるが、別の一般メンバーは 403 になる', async () => {
    // Given: メンバーAの投稿（ready および変換ロック中）と、管理者・別メンバーBのトークン
    const { app, ownerToken, memberBToken, readyId, lockedId } = await createMediaTestApp();

    try {
      // When: 別メンバーBによる削除、変換ロック中メディアの削除、管理者による削除を順に実行する
      const forbidden = await app.inject({
        method: 'DELETE',
        url: `/v1/media/${readyId}`,
        headers: { authorization: `Bearer ${memberBToken}` },
      });
      const locked = await app.inject({
        method: 'DELETE',
        url: `/v1/media/${lockedId}`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      const byOwner = await app.inject({
        method: 'DELETE',
        url: `/v1/media/${readyId}`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });

      // Then: 別メンバーは 403、変換ロック中は 409、管理者による削除は 204 になる
      assert.equal(forbidden.statusCode, 403);
      assert.equal(locked.statusCode, 409);
      assert.equal(byOwner.statusCode, 204);
    } finally {
      await app.close();
    }
  });

  it('旧形式の original キーを持つレコードが含まれていても例外を投げず URL 未付与として扱う', () => {
    // Given: 移行前の旧構成で processed_key が original/ を指しているレコード
    const familyId = newId();
    const id = newId();
    const legacyRow: MediaRow = {
      id,
      kind: 'image',
      status: 'ready',
      caption: null,
      created_at: new Date('2026-01-01T00:00:00Z'),
      author_id: newId(),
      display_name: '管理者',
      paired_video_key: `${familyId}/original/${id}.jpg`,
      processed_key: `${familyId}/original/${id}.jpg`,
      processed_paired_video_key: null,
      thumbnail_key: null,
    };

    // When: クライアント返却用の MediaDto へ変換する
    const dto = toMediaDto(legacyRow);

    // Then: 例外で一覧全体を落とすことなく、原本 URL は公開せず undefined になる
    assert.equal(dto.playbackUrl, undefined);
  });
});
