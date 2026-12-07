import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import jwt from '@fastify/jwt';
import Fastify from 'fastify';
import type { UserRole } from '@tsumugi/contracts';
import { newId } from '../auth.js';
import { AppError, registerErrorHandler } from '../errors.js';
import { createMemoryRateLimiter } from '../rateLimit.js';
import { registerAuthRoutes, type AuthRepository, type AuthUserRecord } from './auth.js';

describe('認証 API（routes/auth）', () => {
  async function createAuthTestApp(maxAttempts = 10) {
    const users = new Map<string, AuthUserRecord & { email: string }>();
    const validInvites = new Map<string, string>(); // code -> familyId

    const repo: AuthRepository = {
      async registerUser(input) {
        for (const existing of users.values()) {
          if (existing.email === input.email) {
            throw new AppError(409, 'このメールアドレスは登録済みです。');
          }
        }

        let familyId: string;
        let role: UserRole;
        if (users.size === 0) {
          familyId = newId();
          role = 'owner';
        } else {
          if (!input.inviteCode) {
            throw new AppError(403, '招待コードが必要です。');
          }
          const invitedFamily = validInvites.get(input.inviteCode);
          if (!invitedFamily) {
            throw new AppError(403, '招待コードが無効、または期限切れです。');
          }
          validInvites.delete(input.inviteCode);
          familyId = invitedFamily;
          role = 'member';
        }

        const id = newId();
        users.set(id, {
          id,
          familyId,
          role,
          displayName: input.displayName,
          passwordHash: input.passwordHash,
          email: input.email,
        });
        return { id, familyId, role };
      },

      async findByEmail(email) {
        for (const user of users.values()) {
          if (user.email === email) return user;
        }
        return undefined;
      },

      async findProfileById(id, familyId) {
        const user = users.get(id);
        if (!user || user.familyId !== familyId) return undefined;
        return {
          id: user.id,
          familyId: user.familyId,
          role: user.role,
          displayName: user.displayName,
        };
      },
    };

    const app = Fastify({ logger: false });
    await app.register(jwt, { secret: 'auth-route-unit-test-secret-value' });
    registerErrorHandler(app);
    registerAuthRoutes(app, repo, createMemoryRateLimiter({ maxAttempts, windowMs: 60_000 }));
    return { app, users, validInvites };
  }

  it('最初のユーザーは招待コード不要で管理者 (owner) として登録できる', async () => {
    // Given: ユーザーが 1 人も登録されていない初期状態
    const { app } = await createAuthTestApp();

    try {
      // When: 招待コードなしで新規登録 API を呼び出す
      const response = await app.inject({
        method: 'POST',
        url: '/v1/auth/register',
        payload: {
          email: 'Owner@Example.com',
          password: 'password1234',
          displayName: 'お父さん',
        },
      });

      // Then: 201 Created で owner 権限のユーザーとアクセストークンが発行される
      assert.equal(response.statusCode, 201);
      const body = response.json();
      assert.equal(body.user.role, 'owner');
      assert.ok(body.accessToken);
    } finally {
      await app.close();
    }
  });

  it('2 人目以降は招待コードなし・無効コードでは 403、有効コードなら 1 回だけ member 登録できる', async () => {
    // Given: 最初の管理者が登録済みで、使い捨て招待コード INVITE88 が 1 件発行された状態
    const { app, validInvites } = await createAuthTestApp();

    try {
      const first = await app.inject({
        method: 'POST',
        url: '/v1/auth/register',
        payload: { email: 'owner@example.com', password: 'password1234', displayName: '管理者' },
      });
      const familyId = first.json().user.familyId as string;
      validInvites.set('INVITE88', familyId);

      // When: 招待コード未指定・有効コード指定・同一コード再利用の 3 パターンで登録を試みる
      const noInvite = await app.inject({
        method: 'POST',
        url: '/v1/auth/register',
        payload: { email: 'member1@example.com', password: 'password1234' },
      });
      const ok = await app.inject({
        method: 'POST',
        url: '/v1/auth/register',
        payload: {
          email: 'member1@example.com',
          password: 'password1234',
          inviteCode: 'INVITE88',
        },
      });
      const reused = await app.inject({
        method: 'POST',
        url: '/v1/auth/register',
        payload: {
          email: 'member2@example.com',
          password: 'password1234',
          inviteCode: 'INVITE88',
        },
      });

      // Then: 未指定と再利用は 403 で拒否され、有効コードの初回のみ同一家族の member (201) になる
      assert.equal(noInvite.statusCode, 403);
      assert.equal(ok.statusCode, 201);
      assert.equal(ok.json().user.role, 'member');
      assert.equal(ok.json().user.familyId, familyId);
      assert.equal(reused.statusCode, 403);
    } finally {
      await app.close();
    }
  });

  it('重複メールアドレス登録は 409、不正なメールや 8 文字未満パスワードは 400 を返す', async () => {
    // Given: owner@example.com がすでに登録されている状態
    const { app } = await createAuthTestApp();

    try {
      await app.inject({
        method: 'POST',
        url: '/v1/auth/register',
        payload: { email: 'owner@example.com', password: 'password1234' },
      });

      // When: 大文字混じりの同一メール、および 8 文字未満の短いパスワードで登録を試みる
      const dup = await app.inject({
        method: 'POST',
        url: '/v1/auth/register',
        payload: { email: 'OWNER@example.com', password: 'password1234' },
      });
      const badInput = await app.inject({
        method: 'POST',
        url: '/v1/auth/register',
        payload: { email: 'owner2@example.com', password: 'short' },
      });

      // Then: 重複メールは 409 Conflict、短すぎるパスワードは 400 Bad Request になる
      assert.equal(dup.statusCode, 409);
      assert.equal(badInput.statusCode, 400);
    } finally {
      await app.close();
    }
  });

  it('ログインは正しい認証情報でトークンを返し、誤パスワードは 401 を返す', async () => {
    // Given: 登録済みの管理者アカウント
    const { app } = await createAuthTestApp();

    try {
      await app.inject({
        method: 'POST',
        url: '/v1/auth/register',
        payload: { email: 'owner@example.com', password: 'password1234', displayName: '管理者' },
      });

      // When: 正しいパスワード（大文字メール）と誤ったパスワードでそれぞれログインする
      const ok = await app.inject({
        method: 'POST',
        url: '/v1/auth/login',
        payload: { email: 'OWNER@example.com', password: 'password1234' },
      });
      const ng = await app.inject({
        method: 'POST',
        url: '/v1/auth/login',
        payload: { email: 'owner@example.com', password: 'wrong-password' },
      });

      // Then: 正しい認証情報は 200 でプロフィールを返し、誤パスワードは 401 になる
      assert.equal(ok.statusCode, 200);
      assert.equal(ok.json().user.displayName, '管理者');
      assert.equal(ng.statusCode, 401);
    } finally {
      await app.close();
    }
  });

  it('GET /v1/me は有効トークンでプロフィールを返し、未認証や削除済みユーザーは 401 を返す', async () => {
    // Given: 登録済みユーザーと発行された JWT アクセストークン
    const { app, users } = await createAuthTestApp();

    try {
      const reg = await app.inject({
        method: 'POST',
        url: '/v1/auth/register',
        payload: { email: 'owner@example.com', password: 'password1234', displayName: '管理者' },
      });
      const { accessToken, user } = reg.json();

      // When: 未認証、有効トークン、および DB からユーザー削除後のトークンで /v1/me を呼び出す
      const unauth = await app.inject({ method: 'GET', url: '/v1/me' });
      const me = await app.inject({
        method: 'GET',
        url: '/v1/me',
        headers: { authorization: `Bearer ${accessToken}` },
      });
      users.delete(user.id);
      const deleted = await app.inject({
        method: 'GET',
        url: '/v1/me',
        headers: { authorization: `Bearer ${accessToken}` },
      });

      // Then: 有効ユーザーのみ 200 を返し、未認証と削除済みユーザーは 401 になる
      assert.equal(unauth.statusCode, 401);
      assert.equal(me.statusCode, 200);
      assert.equal(me.json().id, user.id);
      assert.equal(deleted.statusCode, 401);
    } finally {
      await app.close();
    }
  });

  it('ログインの連続試行が上限を超えると 429 Too Many Requests で抑止される', async () => {
    // Given: 1 ウィンドウあたり最大 2 回に制限した認証アプリ
    const { app } = await createAuthTestApp(2);

    try {
      // When: 誤った認証情報で 3 回連続してログインを試行する
      const first = await app.inject({
        method: 'POST',
        url: '/v1/auth/login',
        payload: { email: 'nobody@example.com', password: 'wrong-password' },
      });
      const second = await app.inject({
        method: 'POST',
        url: '/v1/auth/login',
        payload: { email: 'nobody@example.com', password: 'wrong-password' },
      });
      const throttled = await app.inject({
        method: 'POST',
        url: '/v1/auth/login',
        payload: { email: 'nobody@example.com', password: 'wrong-password' },
      });

      // Then: 2 回目までは 401、上限を超えた 3 回目は 429 と Retry-After ヘッダが返る
      assert.equal(first.statusCode, 401);
      assert.equal(second.statusCode, 401);
      assert.equal(throttled.statusCode, 429);
      assert.ok(throttled.headers['retry-after']);
    } finally {
      await app.close();
    }
  });
});
