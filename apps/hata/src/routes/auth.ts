import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AuthResponse, UserProfile, UserRole } from '@tsumugi/contracts';
import {
  hashInviteCode,
  hashPassword,
  newId,
  requireUser,
  verifyPasswordConstantTime,
} from '../auth.js';
import { sql } from '../db/client.js';
import { AppError } from '../errors.js';
import {
  defaultAuthRateLimiter,
  requireRateLimit,
  type RateLimiter,
} from '../rateLimit.js';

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

export type AuthUserRecord = {
  id: string;
  familyId: string;
  role: UserRole;
  displayName: string;
  passwordHash: string;
};

export type AuthRepository = {
  registerUser: (input: {
    email: string;
    displayName: string;
    passwordHash: string;
    inviteCode?: string;
  }) => Promise<{ id: string; familyId: string; role: UserRole }>;
  findByEmail: (email: string) => Promise<AuthUserRecord | undefined>;
  findProfileById: (id: string, familyId: string) => Promise<UserProfile | undefined>;
};

const defaultRepository: AuthRepository = {
  async registerUser(input) {
    // ユーザー作成と初回家族作成／招待コード消費を同一トランザクションで原子的に実行する。
    return sql.begin(async (tx) => {
      const db = tx as unknown as typeof sql;

      await db`SELECT pg_advisory_xact_lock(${INITIAL_REGISTRATION_LOCK_KEY})`;

      const existing = await db<{ id: string }[]>`
        SELECT id FROM users WHERE email = ${input.email}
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
        const familyName = `${input.displayName}の家族`;
        await db`INSERT INTO families (id, name) VALUES (${familyId}, ${familyName})`;
      } else {
        if (!input.inviteCode) {
          throw new AppError(403, '招待コードが必要です。');
        }

        // UPDATE ... RETURNING により同一招待コードの同時二重使用を構造的に防ぐ。
        const [consumedInvite] = await db<{ id: string; family_id: string }[]>`
          UPDATE invites
          SET used_at = now()
          WHERE code_hash = ${hashInviteCode(input.inviteCode)}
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
      await db`
        INSERT INTO users (id, family_id, email, display_name, password_hash, role)
        VALUES (${userId}, ${familyId}, ${input.email}, ${input.displayName}, ${input.passwordHash}, ${role})
      `;

      return { id: userId, familyId, role };
    });
  },

  async findByEmail(email) {
    const [row] = await sql<{
      id: string;
      family_id: string;
      role: UserRole;
      display_name: string;
      password_hash: string;
    }[]>`
      SELECT id, family_id, role, password_hash, display_name
      FROM users
      WHERE email = ${email}
    `;
    if (!row) return undefined;
    return {
      id: row.id,
      familyId: row.family_id,
      role: row.role,
      displayName: row.display_name,
      passwordHash: row.password_hash,
    };
  },

  async findProfileById(id, familyId) {
    const [row] = await sql<{
      id: string;
      family_id: string;
      role: UserRole;
      display_name: string;
    }[]>`
      SELECT id, family_id, role, display_name
      FROM users
      WHERE id = ${id} AND family_id = ${familyId}
    `;
    if (!row) return undefined;
    return {
      id: row.id,
      familyId: row.family_id,
      role: row.role,
      displayName: row.display_name,
    };
  },
};

/**
 * 認証（新規登録・ログイン・自身のプロフィール取得）ルートを登録する。
 */
export function registerAuthRoutes(
  app: FastifyInstance,
  repo: AuthRepository = defaultRepository,
  rateLimiter: RateLimiter = defaultAuthRateLimiter,
): void {
  function issueToken(user: { id: string; familyId: string; role: UserRole }): string {
    return app.jwt.sign(
      { sub: user.id, familyId: user.familyId, role: user.role },
      { expiresIn: JWT_EXPIRES_IN },
    );
  }

  app.post(
    '/v1/auth/register',
    { preHandler: requireRateLimit('register', rateLimiter) },
    async (request, reply) => {
      const body = registerSchema.parse(request.body);
      const passwordHash = await hashPassword(body.password);
      const displayName = body.displayName ?? body.email.split('@')[0];

      const created = await repo.registerUser({
        email: body.email,
        displayName,
        passwordHash,
        inviteCode: body.inviteCode,
      });

      const response: AuthResponse = {
        accessToken: issueToken(created),
        user: created,
      };
      return reply.code(201).send(response);
    },
  );

  app.post(
    '/v1/auth/login',
    { preHandler: requireRateLimit('login', rateLimiter) },
    async (request, reply) => {
      const body = loginSchema.parse(request.body);
      const user = await repo.findByEmail(body.email);
      const passwordMatched = await verifyPasswordConstantTime(body.password, user?.passwordHash);

      if (!user || !passwordMatched) {
        return reply
          .code(401)
          .send({ message: 'メールアドレスまたはパスワードが正しくありません。' });
      }

      const profile: UserProfile = {
        id: user.id,
        familyId: user.familyId,
        role: user.role,
        displayName: user.displayName,
      };
      const response: AuthResponse = {
        accessToken: issueToken(profile),
        user: profile,
      };
      return response;
    },
  );

  app.get('/v1/me', { preHandler: requireUser }, async (request, reply) => {
    const profile = await repo.findProfileById(request.user.sub, request.user.familyId);
    if (!profile) {
      return reply.code(401).send({ message: 'セッションが無効です。' });
    }
    return profile;
  });
}
