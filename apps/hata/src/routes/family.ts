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

type FamilyMemberRow = {
  id: string;
  display_name: string;
  email: string;
  role: UserRole;
  created_at: Date;
};

/**
 * 家族管理者（owner）向けのメンバー管理・招待コード発行ルートを登録する。
 */
export function registerFamilyRoutes(app: FastifyInstance): void {
  app.get(
    '/v1/family/members',
    { preHandler: requireOwner('家族一覧を表示できるのは管理者のみです。') },
    async (request) => {
      const rows = await sql<FamilyMemberRow[]>`
        SELECT id, display_name, email, role, created_at
        FROM users
        WHERE family_id = ${request.user.familyId}
        ORDER BY CASE role WHEN 'owner' THEN 0 ELSE 1 END, created_at ASC
      `;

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

      const [member] = await sql<{ id: string }[]>`
        SELECT id
        FROM users
        WHERE id = ${id} AND family_id = ${request.user.familyId}
      `;
      if (!member) {
        return reply.code(404).send({ message: '家族メンバーが見つかりません。' });
      }

      if (body.email) {
        const [existing] = await sql<{ id: string }[]>`
          SELECT id FROM users WHERE email = ${body.email} AND id <> ${id}
        `;
        if (existing) {
          return reply.code(409).send({ message: 'このメールアドレスはすでに使われています。' });
        }
      }

      const passwordHash = body.password ? await hashPassword(body.password) : undefined;
      if (body.email && passwordHash) {
        await sql`
          UPDATE users SET email = ${body.email}, password_hash = ${passwordHash}
          WHERE id = ${id}
        `;
      } else if (body.email) {
        await sql`UPDATE users SET email = ${body.email} WHERE id = ${id}`;
      } else if (passwordHash) {
        await sql`UPDATE users SET password_hash = ${passwordHash} WHERE id = ${id}`;
      }

      return reply.code(204).send();
    },
  );

  app.post(
    '/v1/invites',
    { preHandler: requireOwner('招待を作成できるのは管理者のみです。') },
    async (request, reply) => {
      const { expiresInHours } = createInviteSchema.parse(request.body ?? {});
      const code = newInviteCode();

      await sql`
        INSERT INTO invites (id, family_id, code_hash, expires_at, created_by)
        VALUES (
          ${newId()},
          ${request.user.familyId},
          ${hashInviteCode(code)},
          now() + (${expiresInHours} * interval '1 hour'),
          ${request.user.sub}
        )
      `;

      const response: InviteResponse = { code, expiresInHours };
      return reply.code(201).send(response);
    },
  );
}
