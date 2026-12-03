import type { FastifyInstance } from 'fastify';
import { sql } from '../db/client.js';
import { checkRedis } from '../queue.js';
import { checkStorage } from '../storage.js';

const DEFAULT_READINESS_PROBE_TIMEOUT_MS = 2500;

export type HealthRouteDeps = {
  checkDatabase: () => Promise<unknown>;
  checkRedis: () => Promise<unknown>;
  checkStorage: () => Promise<unknown>;
  checkWorker: () => Promise<unknown>;
  probeTimeoutMs: number;
};

const defaultDeps: HealthRouteDeps = {
  checkDatabase: async () => {
    await sql`SELECT 1`;
  },
  checkRedis,
  checkStorage,
  checkWorker: async () => {
    const rows = await sql`
      SELECT id
      FROM worker_health
      WHERE seen_at > now() - interval '45 seconds'
    `;
    if (rows.length === 0) {
      throw new Error('worker unavailable');
    }
  },
  probeTimeoutMs: DEFAULT_READINESS_PROBE_TIMEOUT_MS,
};

/**
 * タイムアウト付きで依存サービスの健全性を検査する。
 * いずれかのプローブがハングしても `/ready` 全体の応答が遅延しないようにする。
 */
async function probeWithTimeout(task: () => Promise<unknown>, timeoutMs: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      task(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      }),
    ]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * ヘルスチェック（Liveness / Readiness）ルートを登録する。
 */
export function registerHealthRoutes(
  app: FastifyInstance,
  overrides: Partial<HealthRouteDeps> = {},
): void {
  const deps: HealthRouteDeps = { ...defaultDeps, ...overrides };

  // プロセス生存確認。weaver 起動前でも通過できるよう依存先チェックを含めない。
  app.get('/health', async () => ({ status: 'ok' }));

  // DB・Redis・両ストレージ・weaver ハートビートの全依存先を一括検証する。
  app.get('/ready', async (_request, reply) => {
    const [database, redis, storage, worker] = await Promise.all([
      probeWithTimeout(deps.checkDatabase, deps.probeTimeoutMs),
      probeWithTimeout(deps.checkRedis, deps.probeTimeoutMs),
      probeWithTimeout(deps.checkStorage, deps.probeTimeoutMs),
      probeWithTimeout(deps.checkWorker, deps.probeTimeoutMs),
    ]);

    const checks = { database, redis, storage, worker };
    const ok = Object.values(checks).every(Boolean);
    return reply.code(ok ? 200 : 503).send({
      status: ok ? 'ok' : 'degraded',
      checks,
    });
  });
}
