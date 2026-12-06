import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { UserRole } from '@tsumugi/contracts';

const scrypt = promisify(scryptCallback);

const PASSWORD_SALT_BYTES = 16;
const PASSWORD_KEY_BYTES = 64;

// 0/O や 1/I など目視で誤読しやすい文字を除いた 32 文字。
// 8 文字生成することで 32^8 = 2^40 (40 bit) のエントロピーを確保する。
const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const INVITE_CODE_LENGTH = 8;

declare module '@fastify/jwt' {
  interface FastifyJWT {
    user: {
      sub: string;
      familyId: string;
      role: UserRole;
    };
  }
}

/**
 * ランダムなソルトと scrypt を用いてパスワードをハッシュ化する。
 * 出力形式は `<hex salt>:<hex derived key>`。
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(PASSWORD_SALT_BYTES).toString('hex');
  const digest = (await scrypt(password, salt, PASSWORD_KEY_BYTES)) as Buffer;
  return `${salt}:${digest.toString('hex')}`;
}

/**
 * 平文パスワードと保存済みハッシュを定数時間比較で照合する。
 * 不正な形式やハッシュ長不一致時は例外を投げず false を返す。
 */
export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [salt, expectedHex] = encoded.split(':');
  if (!salt || !expectedHex) return false;

  const expected = Buffer.from(expectedHex, 'hex');
  if (expected.length !== PASSWORD_KEY_BYTES) return false;

  const digest = (await scrypt(password, salt, PASSWORD_KEY_BYTES)) as Buffer;
  return timingSafeEqual(digest, expected);
}

let dummyPasswordHashPromise: Promise<string> | undefined;

/**
 * 未登録メールアドレスに対するログイン試行でも同等の scrypt 計算を実行し、
 * 応答時間差によるアカウント存在推測（タイミング攻撃）を防ぐ。
 */
export async function verifyPasswordConstantTime(
  password: string,
  encoded: string | undefined,
): Promise<boolean> {
  if (!encoded) {
    dummyPasswordHashPromise ??= hashPassword(randomBytes(32).toString('hex'));
    const dummyHash = await dummyPasswordHashPromise;
    await verifyPassword(password, dummyHash);
    return false;
  }
  return verifyPassword(password, encoded);
}

/** 招待コードを DB 保存・検索用に SHA-256 でハッシュ化する。 */
export function hashInviteCode(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

/** UUIDv4 形式の新規識別子を発行する。 */
export function newId(): string {
  return randomUUID();
}

/** 家族メンバー招待用の 8 文字コードを生成する。 */
export function newInviteCode(): string {
  // 32 文字のアルファベットに対し下位 5 bit (& 31) を取ることで剰余バイアスをなくす。
  return Array.from(randomBytes(INVITE_CODE_LENGTH), (byte) => INVITE_ALPHABET[byte & 31]).join('');
}

/** JWT を検証し、認証済みユーザーのみ後続ハンドラへ通す preHandler。 */
export async function requireUser(request: FastifyRequest): Promise<void> {
  await request.jwtVerify();
}

/** 家族の管理者（owner）権限を要求する preHandler を生成する。 */
export function requireOwner(deniedMessage: string) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    await request.jwtVerify();
    if (request.user.role !== 'owner') {
      return reply.code(403).send({ message: deniedMessage });
    }
  };
}
