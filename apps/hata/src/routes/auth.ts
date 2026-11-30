import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AuthResponse, UserProfile, UserRole } from '@tsumugi/contracts';
import { hashInviteCode, hashPassword, newId, requireUser, verifyPassword } from '../auth.js';
import { sql } from '../db/client.js';
import { AppError } from '../errors.js';

// 初回ユーザー登録時の「最初の 1 人だけを家族管理者にする」判定を直列化するアドバイザリロックキー。
const INITIAL_REGISTRATION_LOCK_KEY = 710924;
const JWT_EXPIRES_IN = '7d';

const registerSchema = z.object({
  email: z.email('有効なメールアドレスを入力してください。').transform((value) => value.toLowerCase()),
  password: z.string().min(8, 'パスワードは8文字以上で入力してください。').max(128),
  displayName: z.string().min(1).max(80).optional(),
  inviteCode: z.string().min(1).optional(),
});

const loginSchema = registerSchema.pick({ email: true, password: true });

type UserRow = {
  id: string;
  family_id: string;
  role: UserRole;
  display_name: string;
  password_hash: string;
};

/**
 * 認証（新規登録・ログイン・自身のプロフィール取得）ルートを登録する。
 */
export function registerAuthRoutes(app: FastifyInstance): void {
  function issueToken(user: { id: string; familyId: string; role: UserRole }): string {
    return app.jwt.sign(
      { sub: user.id, familyId: user.familyId, role: user.role },
      { expiresIn: JWT_EXPIRES_IN },
    );
  }

  app.post('/v1/auth/register', async (request, reply) => {
    const body = registerSchema.parse(request.body);
    const passwordHash = await hashPassword(body.password);

    // ユーザー作成と初回家族作成／招待コード消費を同一トランザクションで原子的に実行する。
    const created = await sql.begin(async (tx) => {
      const db = tx as unknown as typeof sql;

      await db`SELECT pg_advisory_xact_lock(${INITIAL_REGISTRATION_LOCK_KEY})`;

      const existing = await db<{ id: string }[]>`
        SELECT id FROM users WHERE email = ${body.email}
      `;
      if (existing.length > 0) {
        throw new AppError(409, 'このメールアドレスは登録済みです。');
      }

      const [{ count }] = await db<{ count: string }[]>`SELECT count(*) FROM users`;
      const isFirstUser = Number(count) === 0;

      let familyId: string;
      let role: UserRole;

      if (isFirstUser) {
        familyId = newId();
        role = 'owner';
        const familyName = body.displayName ? `${body.displayName}の家族` : 'わが家';
        await db`INSERT INTO families (id, name) VALUES (${familyId}, ${familyName})`;
      } else {
        if (!body.inviteCode) {
          throw new AppError(403, '招待コードが必要です。');
        }

        // UPDATE ... RETURNING により同一招待コードの同時二重使用を構造的に防ぐ。
        const [consumedInvite] = await db<{ id: string; family_id: string }[]>`
          UPDATE invites
          SET used_at = now()
          WHERE code_hash = ${hashInviteCode(body.inviteCode)}
            AND used_at IS NULL
            AND expires_at > now()
          RETURNING id, family_id
        `;
        if (!consumedInvite) {
          throw new AppError(403, '招待コードが無効、または期限切れです。');
        }

        familyId = consumedInvite.family_id;
        role = 'member';
      }

      const userId = newId();
      const displayName = body.displayName ?? body.email.split('@')[0];
      await db`
        INSERT INTO users (id, family_id, email, display_name, password_hash, role)
        VALUES (${userId}, ${familyId}, ${body.email}, ${displayName}, ${passwordHash}, ${role})
      `;

      return { id: userId, familyId, role };
    });

    const response: AuthResponse = {
      accessToken: issueToken(created),
      user: created,
    };
    return reply.code(201).send(response);
  });

  app.post('/v1/auth/login', async (request, reply) => {
    const body = loginSchema.parse(request.body);
    const [user] = await sql<UserRow[]>`
      SELECT id, family_id, role, password_hash, display_name
      FROM users
      WHERE email = ${body.email}
    `;

    if (!user || !(await verifyPassword(body.password, user.password_hash))) {
      return reply
        .code(401)
        .send({ message: 'メールアドレスまたはパスワードが正しくありません。' });
    }

    const profile: UserProfile = {
      id: user.id,
      familyId: user.family_id,
      role: user.role,
      displayName: user.display_name,
    };
    const response: AuthResponse = {
      accessToken: issueToken(profile),
      user: profile,
    };
    return response;
  });

  app.get('/v1/me', { preHandler: requireUser }, async (request, reply) => {
    const [user] = await sql<Omit<UserRow, 'password_hash'>[]>`
      SELECT id, family_id, role, display_name
      FROM users
      WHERE id = ${request.user.sub} AND family_id = ${request.user.familyId}
    `;
    if (!user) {
      return reply.code(401).send({ message: 'セッションが無効です。' });
    }

    const profile: UserProfile = {
      id: user.id,
      familyId: user.family_id,
      role: user.role,
      displayName: user.display_name,
    };
    return profile;
  });
}
