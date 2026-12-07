import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import jwt from '@fastify/jwt';
import Fastify from 'fastify';
import { newId, verifyPassword } from '../auth.js';
import { registerErrorHandler } from '../errors.js';
import {
  registerFamilyRoutes,
  type FamilyMemberRow,
  type FamilyRepository,
} from './family.js';

describe('家族管理・招待 API（routes/family）', () => {
  async function createFamilyTestApp() {
    const familyId = newId();
    const ownerId = newId();
    const memberId = newId();
    const otherFamilyMemberId = newId();

    const members = new Map<string, FamilyMemberRow & { familyId: string; passwordHash?: string }>([
      [
        ownerId,
        {
          id: ownerId,
          familyId,
          display_name: '管理者',
          email: 'owner@example.com',
          role: 'owner',
          created_at: new Date('2026-01-01T00:00:00Z'),
        },
      ],
      [
        memberId,
        {
          id: memberId,
          familyId,
          display_name: 'メンバー',
          email: 'member@example.com',
          role: 'member',
          created_at: new Date('2026-01-02T00:00:00Z'),
        },
      ],
      [
        otherFamilyMemberId,
        {
          id: otherFamilyMemberId,
          familyId: newId(),
          display_name: '別家族',
          email: 'other@example.com',
          role: 'owner',
          created_at: new Date('2026-01-03T00:00:00Z'),
        },
      ],
    ]);

    const createdInvites: Array<{ familyId: string; codeHash: string; expiresInHours: number }> = [];

    const repo: FamilyRepository = {
      async listMembers(targetFamilyId) {
        return [...members.values()].filter((m) => m.familyId === targetFamilyId);
      },
      async existsInFamily(targetId, targetFamilyId) {
        return members.get(targetId)?.familyId === targetFamilyId;
      },
      async isEmailTakenByOther(email, excludeMemberId) {
        return [...members.values()].some((m) => m.email === email && m.id !== excludeMemberId);
      },
      async updateMemberCredentials(targetId, { email, passwordHash }) {
        const target = members.get(targetId);
        if (!target) return;
        if (email) target.email = email;
        if (passwordHash) target.passwordHash = passwordHash;
      },
      async createInvite(input) {
        createdInvites.push({
          familyId: input.familyId,
          codeHash: input.codeHash,
          expiresInHours: input.expiresInHours,
        });
      },
    };

    const app = Fastify({ logger: false });
    await app.register(jwt, { secret: 'family-route-unit-test-secret-value' });
    registerErrorHandler(app);
    registerFamilyRoutes(app, repo);

    const ownerToken = app.jwt.sign({ sub: ownerId, familyId, role: 'owner' });
    const memberToken = app.jwt.sign({ sub: memberId, familyId, role: 'member' });

    return {
      app,
      ownerToken,
      memberToken,
      memberId,
      otherFamilyMemberId,
      members,
      createdInvites,
    };
  }

  it('GET /v1/family/members は管理者のみ同一家族のメンバー一覧を 200 で取得でき、一般メンバーは 403 になる', async () => {
    // Given: 同一家族の管理者・一般メンバーと、別家族のユーザーが存在する状態
    const { app, ownerToken, memberToken } = await createFamilyTestApp();

    try {
      // When: 管理者トークンと一般メンバートークンのそれぞれでメンバー一覧を取得する
      const ok = await app.inject({
        method: 'GET',
        url: '/v1/family/members',
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      const denied = await app.inject({
        method: 'GET',
        url: '/v1/family/members',
        headers: { authorization: `Bearer ${memberToken}` },
      });

      // Then: 管理者は自家族の 2 名のみ 200 で取得でき、一般メンバーは 403 で拒否される
      assert.equal(ok.statusCode, 200);
      assert.equal(ok.json().members.length, 2);
      assert.equal(denied.statusCode, 403);
    } finally {
      await app.close();
    }
  });

  it('PATCH /v1/family/members/:id で管理者がメンバーのメール・パスワードを更新できる', async () => {
    // Given: 同一家族に所属する管理者と更新対象の一般メンバー
    const { app, ownerToken, memberId, members } = await createFamilyTestApp();

    try {
      // When: 管理者が対象メンバーの新しいメールアドレスとパスワードを PATCH 送信する
      const response = await app.inject({
        method: 'PATCH',
        url: `/v1/family/members/${memberId}`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { email: 'NEW@Example.com', password: 'new-password-123' },
      });

      // Then: 204 No Content となり、小文字正規化されたメールと検証可能なパスワードハッシュが保存される
      assert.equal(response.statusCode, 204);
      const updated = members.get(memberId);
      assert.ok(updated?.passwordHash);
      assert.equal(updated.email, 'new@example.com');
      assert.equal(await verifyPassword('new-password-123', updated.passwordHash), true);
    } finally {
      await app.close();
    }
  });

  it('PATCH /v1/family/members/:id は別家族メンバーを 404、メール重複を 409、変更内容なしを 400、一般メンバーを 403 にする', async () => {
    // Given: 管理者・一般メンバー・別家族メンバーが存在する状態
    const { app, ownerToken, memberToken, memberId, otherFamilyMemberId } =
      await createFamilyTestApp();

    try {
      // When: 別家族 ID 指定・既存メール重複・空オブジェクト送信・一般メンバーによる更新をそれぞれ試行する
      const otherFamily = await app.inject({
        method: 'PATCH',
        url: `/v1/family/members/${otherFamilyMemberId}`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { email: 'changed@example.com' },
      });
      const dup = await app.inject({
        method: 'PATCH',
        url: `/v1/family/members/${memberId}`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { email: 'owner@example.com' },
      });
      const empty = await app.inject({
        method: 'PATCH',
        url: `/v1/family/members/${memberId}`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: {},
      });
      const denied = await app.inject({
        method: 'PATCH',
        url: `/v1/family/members/${memberId}`,
        headers: { authorization: `Bearer ${memberToken}` },
        payload: { email: 'self@example.com' },
      });

      // Then: それぞれ 404 / 409 / 400 / 403 の適切なエラーコードで拒否される
      assert.equal(otherFamily.statusCode, 404);
      assert.equal(dup.statusCode, 409);
      assert.equal(empty.statusCode, 400);
      assert.equal(denied.statusCode, 403);
    } finally {
      await app.close();
    }
  });

  it('POST /v1/invites は管理者のみ招待コードを発行でき、期限外や一般メンバーは拒否される', async () => {
    // Given: 管理者と一般メンバーの認証トークン
    const { app, ownerToken, memberToken, createdInvites } = await createFamilyTestApp();

    try {
      // When: 管理者による正常発行 (48h)、上限超過時間 (999h)、一般メンバーによる発行をそれぞれ試行する
      const ok = await app.inject({
        method: 'POST',
        url: '/v1/invites',
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { expiresInHours: 48 },
      });
      const invalidHours = await app.inject({
        method: 'POST',
        url: '/v1/invites',
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { expiresInHours: 999 },
      });
      const denied = await app.inject({
        method: 'POST',
        url: '/v1/invites',
        headers: { authorization: `Bearer ${memberToken}` },
        payload: {},
      });

      // Then: 正常発行のみ 201 で 8 文字コードを返し、期限不正は 400、権限不足は 403 になる
      assert.equal(ok.statusCode, 201);
      assert.equal(ok.json().expiresInHours, 48);
      assert.equal(ok.json().code.length, 8);
      assert.equal(createdInvites.length, 1);
      assert.equal(invalidHours.statusCode, 400);
      assert.equal(denied.statusCode, 403);
    } finally {
      await app.close();
    }
  });
});
