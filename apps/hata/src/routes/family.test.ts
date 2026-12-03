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
    const { app, ownerToken, memberToken } = await createFamilyTestApp();
    try {
      const ok = await app.inject({
        method: 'GET',
        url: '/v1/family/members',
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      assert.equal(ok.statusCode, 200);
      assert.equal(ok.json().members.length, 2);

      const denied = await app.inject({
        method: 'GET',
        url: '/v1/family/members',
        headers: { authorization: `Bearer ${memberToken}` },
      });
      assert.equal(denied.statusCode, 403);
    } finally {
      await app.close();
    }
  });

  it('PATCH /v1/family/members/:id で管理者がメンバーのメール・パスワードを更新できる', async () => {
    const { app, ownerToken, memberId, members } = await createFamilyTestApp();
    try {
      const response = await app.inject({
        method: 'PATCH',
        url: `/v1/family/members/${memberId}`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { email: 'NEW@Example.com', password: 'new-password-123' },
      });

      assert.equal(response.statusCode, 204);
      const updated = members.get(memberId)!;
      assert.equal(updated.email, 'new@example.com');
      assert.ok(updated.passwordHash);
      assert.equal(await verifyPassword('new-password-123', updated.passwordHash), true);
    } finally {
      await app.close();
    }
  });

  it('PATCH /v1/family/members/:id は別家族メンバーを 404、メール重複を 409、変更内容なしを 400、一般メンバーを 403 にする', async () => {
    const { app, ownerToken, memberToken, memberId, otherFamilyMemberId } =
      await createFamilyTestApp();
    try {
      const otherFamily = await app.inject({
        method: 'PATCH',
        url: `/v1/family/members/${otherFamilyMemberId}`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { email: 'changed@example.com' },
      });
      assert.equal(otherFamily.statusCode, 404);

      const dup = await app.inject({
        method: 'PATCH',
        url: `/v1/family/members/${memberId}`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { email: 'owner@example.com' },
      });
      assert.equal(dup.statusCode, 409);

      const empty = await app.inject({
        method: 'PATCH',
        url: `/v1/family/members/${memberId}`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: {},
      });
      assert.equal(empty.statusCode, 400);

      const denied = await app.inject({
        method: 'PATCH',
        url: `/v1/family/members/${memberId}`,
        headers: { authorization: `Bearer ${memberToken}` },
        payload: { email: 'self@example.com' },
      });
      assert.equal(denied.statusCode, 403);
    } finally {
      await app.close();
    }
  });

  it('POST /v1/invites は管理者のみ招待コードを発行でき、期限外や一般メンバーは拒否される', async () => {
    const { app, ownerToken, memberToken, createdInvites } = await createFamilyTestApp();
    try {
      const ok = await app.inject({
        method: 'POST',
        url: '/v1/invites',
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { expiresInHours: 48 },
      });
      assert.equal(ok.statusCode, 201);
      assert.equal(ok.json().expiresInHours, 48);
      assert.equal(ok.json().code.length, 8);
      assert.equal(createdInvites.length, 1);

      const invalidHours = await app.inject({
        method: 'POST',
        url: '/v1/invites',
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { expiresInHours: 999 },
      });
      assert.equal(invalidHours.statusCode, 400);

      const denied = await app.inject({
        method: 'POST',
        url: '/v1/invites',
        headers: { authorization: `Bearer ${memberToken}` },
        payload: {},
      });
      assert.equal(denied.statusCode, 403);
    } finally {
      await app.close();
    }
  });
});
