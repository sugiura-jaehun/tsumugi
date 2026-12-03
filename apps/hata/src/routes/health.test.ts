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
    const app = await createApp({
      checkDatabase: async () => {
        throw new Error('down');
      },
    });
    try {
      const response = await app.inject({ method: 'GET', url: '/health' });
      assert.equal(response.statusCode, 200);
      assert.deepEqual(response.json(), { status: 'ok' });
    } finally {
      await app.close();
    }
  });

  it('GET /ready は DB・Redis・ストレージ・ワーカーがすべて正常なとき 200 を返す', async () => {
    const app = await createApp();
    try {
      const response = await app.inject({ method: 'GET', url: '/ready' });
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
    const app = await createApp({
      checkWorker: async () => {
        throw new Error('worker unavailable');
      },
    });
    try {
      const response = await app.inject({ method: 'GET', url: '/ready' });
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
    const app = await createApp({
      probeTimeoutMs: 30,
      checkStorage: () => new Promise(() => {}),
    });
    try {
      const response = await app.inject({ method: 'GET', url: '/ready' });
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
