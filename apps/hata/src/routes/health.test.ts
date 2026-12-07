import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import Fastify from 'fastify';
import { registerHealthRoutes, type HealthRouteDeps } from './health.js';

describe('ヘルスチェック API（routes/health）', () => {
  async function createApp(overrides: Partial<HealthRouteDeps> = {}) {
    const app = Fastify({ logger: false });
    registerHealthRoutes(app, {
      checkDatabase: async () => undefined,
      checkRedis: async () => 'PONG',
      checkStorage: async () => undefined,
      checkWorker: async () => undefined,
      probeTimeoutMs: 50,
      ...overrides,
    });
    return app;
  }

  it('GET /health は依存サービスの状態に関わらず 200 ok を返す', async () => {
    // Given: DB 接続が失敗している状態のアプリケーション
    const app = await createApp({
      checkDatabase: async () => {
        throw new Error('down');
      },
    });

    try {
      // When: プロセス生存確認エンドポイント GET /health を呼び出す
      const response = await app.inject({ method: 'GET', url: '/health' });

      // Then: 外部依存に影響されず 200 ok が返る
      assert.equal(response.statusCode, 200);
      assert.deepEqual(response.json(), { status: 'ok' });
    } finally {
      await app.close();
    }
  });

  it('GET /ready は DB・Redis・ストレージ・ワーカーがすべて正常なとき 200 を返す', async () => {
    // Given: 全依存サービスのプローブが正常応答するアプリケーション
    const app = await createApp();

    try {
      // When: Readiness エンドポイント GET /ready を呼び出す
      const response = await app.inject({ method: 'GET', url: '/ready' });

      // Then: 200 OK と全項目 true の診断結果が返る
      assert.equal(response.statusCode, 200);
      assert.deepEqual(response.json(), {
        status: 'ok',
        checks: { database: true, redis: true, storage: true, worker: true },
      });
    } finally {
      await app.close();
    }
  });

  it('GET /ready は依存サービスのいずれかが失敗したとき 503 degraded を返す', async () => {
    // Given: weaver ワーカーの心拍確認のみが失敗する状態のアプリケーション
    const app = await createApp({
      checkWorker: async () => {
        throw new Error('worker unavailable');
      },
    });

    try {
      // When: GET /ready を呼び出す
      const response = await app.inject({ method: 'GET', url: '/ready' });

      // Then: 503 Service Unavailable となり、worker のみ false の degraded 応答が返る
      assert.equal(response.statusCode, 503);
      assert.deepEqual(response.json(), {
        status: 'degraded',
        checks: { database: true, redis: true, storage: true, worker: false },
      });
    } finally {
      await app.close();
    }
  });

  it('GET /ready は応答しないプローブをタイムアウトさせ 503 を返す', async () => {
    // Given: ストレージ検査が永久に完了せずハング（NFS 断相当）する状態のアプリケーション
    const app = await createApp({
      probeTimeoutMs: 30,
      checkStorage: () => new Promise(() => {}),
    });

    try {
      // When: GET /ready を呼び出す
      const response = await app.inject({ method: 'GET', url: '/ready' });

      // Then: タイムアウト後に制御が戻り、storage: false の 503 応答が返る
      assert.equal(response.statusCode, 503);
      assert.deepEqual(response.json(), {
        status: 'degraded',
        checks: { database: true, redis: true, storage: false, worker: true },
      });
    } finally {
      await app.close();
    }
  });
});
