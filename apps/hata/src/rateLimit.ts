import type { FastifyReply, FastifyRequest } from 'fastify';
import { redis, type RedisHealthClient } from './queue.js';

const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_MAX_ATTEMPTS = 10;

// INCR と初回 PEXPIRE を同一 Lua スクリプトで原子的に実行し、
// クラッシュ時に TTL なしキーが残留して永久ブロックになる事故を防ぐ。
const INCREMENT_WINDOW_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
return { current, ttl }
`;

export type RateLimitDecision = {
  allowed: boolean;
  retryAfterSeconds: number;
};

export type RateLimiter = {
  consume: (scope: string, clientKey: string) => Promise<RateLimitDecision>;
};

export type RateLimitOptions = {
  windowMs?: number;
  maxAttempts?: number;
  now?: () => number;
};

/**
 * 単体テストおよびローカル検証向けのインメモリ固定ウィンドウレート制限。
 */
export function createMemoryRateLimiter(options: RateLimitOptions = {}): RateLimiter {
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const now = options.now ?? Date.now;
  const buckets = new Map<string, { count: number; expiresAt: number }>();

  return {
    async consume(scope, clientKey) {
      const currentTime = now();
      const key = `${scope}:${clientKey}`;
      const existing = buckets.get(key);

      if (!existing || existing.expiresAt <= currentTime) {
        buckets.set(key, { count: 1, expiresAt: currentTime + windowMs });
        return {
          allowed: true,
          retryAfterSeconds: Math.max(1, Math.ceil(windowMs / 1000)),
        };
      }

      existing.count += 1;
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.expiresAt - currentTime) / 1000));
      return {
        allowed: existing.count <= maxAttempts,
        retryAfterSeconds,
      };
    },
  };
}

/**
 * Redis のアトミック Lua カウンタを用いた認証エンドポイント向けレート制限。
 */
export function createRedisRateLimiter(
  client: RedisHealthClient = redis,
  options: Omit<RateLimitOptions, 'now'> = {},
): RateLimiter {
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;

  return {
    async consume(scope, clientKey) {
      if (client.status === 'wait') {
        await client.connect();
      }

      const redisKey = `tsumugi:ratelimit:${scope}:${clientKey}`;
      const raw = (await client.eval(INCREMENT_WINDOW_LUA, 1, redisKey, windowMs)) as [
        number,
        number,
      ];
      const count = Number(raw[0]);
      const ttlMs = Number(raw[1]) > 0 ? Number(raw[1]) : windowMs;

      return {
        allowed: count <= maxAttempts,
        retryAfterSeconds: Math.max(1, Math.ceil(ttlMs / 1000)),
      };
    },
  };
}

export const defaultAuthRateLimiter: RateLimiter = createRedisRateLimiter();

/**
 * 認証・招待コード登録エンドポイントへのブルートフォース攻撃を抑止する preHandler。
 *
 * Redis が一時的に到達不能な場合は警告ログを残してリクエストを通す（フェイルオープン）。
 * これにより家庭内 LAN でのログイン可用性を維持しつつ、異常自体は `/ready` で検知する。
 */
export function requireRateLimit(scope: string, limiter: RateLimiter = defaultAuthRateLimiter) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const decision = await limiter.consume(scope, request.ip);
      if (!decision.allowed) {
        return reply
          .code(429)
          .header('Retry-After', String(decision.retryAfterSeconds))
          .send({ message: '試行回数が多すぎます。しばらく待ってから再度お試しください。' });
      }
    } catch (error) {
      request.log.warn({ err: error, scope }, 'Rate limiter unavailable; failing open');
    }
  };
}
