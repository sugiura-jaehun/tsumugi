import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { FamilyMember, InviteResponse, UserRole } from '@tsumugi/contracts';
import { hashInviteCode, hashPassword, newId, newInviteCode, requireOwner } from '../auth.js';
import { sql } from '../db/client.js';

const memberIdParamsSchema = z.object({ id: z.uuid() });

const memberUpdateSchema = z
  .object({
    email: z.email('有効なメールアドレスを入力してください。').transform((value) => value.toLowerCase()).optional(),
    password: z.string().min(8, '新しいパスワードは8文字以上で入力してください。').max(128).optional(),
  })
  .refine((body) => body.email !== undefined || body.password !== undefined, {
    message: '変更内容を入力してください。',
  });

const createInviteSchema = z.object({
  expiresInHours: z.number().int().min(1).max(168).default(24),
});

export type FamilyMemberRow = {
  id: string;
  display_name: string;
  email: string;
  role: UserRole;
  created_at: Date;
};

export type FamilyRepository = {
  listMembers: (familyId: string) => Promise<FamilyMemberRow[]>;
  existsInFamily: (memberId: string, familyId: string) => Promise<boolean>;
  isEmailTakenByOther: (email: string, excludeMemberId: string) => Promise<boolean>;
  updateMemberCredentials: (
    memberId: string,
    values: { email?: string; passwordHash?: string },
  ) => Promise<void>;
  createInvite: (input: {
    id: string;
    familyId: string;
    codeHash: string;
    expiresInHours: number;
    createdBy: string;
  }) => Promise<void>;
};

const defaultRepository: FamilyRepository = {
  async listMembers(familyId) {
    return sql<FamilyMemberRow[]>`
      SELECT id, display_name, email, role, created_at
      FROM users
      WHERE family_id = ${familyId}
      ORDER BY CASE role WHEN 'owner' THEN 0 ELSE 1 END, created_at ASC
    `;
  },

  async existsInFamily(memberId, familyId) {
    const [member] = await sql<{ id: string }[]>`
      SELECT id FROM users WHERE id = ${memberId} AND family_id = ${familyId}
    `;
    return Boolean(member);
  },

  async isEmailTakenByOther(email, excludeMemberId) {
    const [existing] = await sql<{ id: string }[]>`
      SELECT id FROM users WHERE email = ${email} AND id <> ${excludeMemberId}
    `;
    return Boolean(existing);
  },

  async updateMemberCredentials(memberId, { email, passwordHash }) {
    if (email && passwordHash) {
      await sql`
        UPDATE users SET email = ${email}, password_hash = ${passwordHash}
        WHERE id = ${memberId}
      `;
    } else if (email) {
      await sql`UPDATE users SET email = ${email} WHERE id = ${memberId}`;
    } else if (passwordHash) {
      await sql`UPDATE users SET password_hash = ${passwordHash} WHERE id = ${memberId}`;
    }
  },

  async createInvite({ id, familyId, codeHash, expiresInHours, createdBy }) {
    await sql`
      INSERT INTO invites (id, family_id, code_hash, expires_at, created_by)
      VALUES (
        ${id},
        ${familyId},
        ${codeHash},
        now() + (${expiresInHours} * interval '1 hour'),
        ${createdBy}
      )
    `;
  },
};

/**
 * 家族管理者（owner）向けのメンバー管理・招待コード発行ルートを登録する。
 */
export function registerFamilyRoutes(
  app: FastifyInstance,
  repo: FamilyRepository = defaultRepository,
): void {
  app.get(
    '/v1/family/members',
    { preHandler: requireOwner('家族一覧を表示できるのは管理者のみです。') },
    async (request) => {
      const rows = await repo.listMembers(request.user.familyId);

      const members: FamilyMember[] = rows.map((row) => ({
        id: row.id,
        name: row.display_name,
        email: row.email,
        role: row.role,
        joinedAt: row.created_at.toISOString(),
      }));
      return { members };
    },
  );

  app.patch(
    '/v1/family/members/:id',
    { preHandler: requireOwner('メンバー情報を変更できるのは管理者のみです。') },
    async (request, reply) => {
      const { id } = memberIdParamsSchema.parse(request.params);
      const body = memberUpdateSchema.parse(request.body);

      if (!(await repo.existsInFamily(id, request.user.familyId))) {
        return reply.code(404).send({ message: '家族メンバーが見つかりません。' });
      }

      if (body.email && (await repo.isEmailTakenByOther(body.email, id))) {
        return reply.code(409).send({ message: 'このメールアドレスはすでに使われています。' });
      }

      const passwordHash = body.password ? await hashPassword(body.password) : undefined;
      await repo.updateMemberCredentials(id, { email: body.email, passwordHash });
      return reply.code(204).send();
    },
  );

  app.post(
    '/v1/invites',
    { preHandler: requireOwner('招待を作成できるのは管理者のみです。') },
    async (request, reply) => {
      const { expiresInHours } = createInviteSchema.parse(request.body ?? {});
      const code = newInviteCode();

      await repo.createInvite({
        id: newId(),
        familyId: request.user.familyId,
        codeHash: hashInviteCode(code),
        expiresInHours,
        createdBy: request.user.sub,
      });

      const response: InviteResponse = { code, expiresInHours };
      return reply.code(201).send(response);
    },
  );
}
