import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import Fastify from 'fastify';
import type { RedisHealthClient } from './queue.js';
import {
  createMemoryRateLimiter,
  createRedisRateLimiter,
  requireRateLimit,
} from './rateLimit.js';

describe('認証レート制限（rateLimit）', () => {
  it('上限回数までは通過し、超過時は 429 と Retry-After ヘッダを返し、ウィンドウ経過後に回復する', async () => {
    let now = 1_700_000_000_000;
    const limiter = createMemoryRateLimiter({
      maxAttempts: 2,
      windowMs: 30_000,
      now: () => now,
    });

    const app = Fastify({ logger: false });
    app.post('/login', { preHandler: requireRateLimit('login', limiter) }, async () => ({
      ok: true,
    }));

    try {
      const first = await app.inject({ method: 'POST', url: '/login' });
      assert.equal(first.statusCode, 200);

      const second = await app.inject({ method: 'POST', url: '/login' });
      assert.equal(second.statusCode, 200);

      const blocked = await app.inject({ method: 'POST', url: '/login' });
      assert.equal(blocked.statusCode, 429);
      assert.equal(blocked.headers['retry-after'], '30');

      // ウィンドウ経過後は再び許可される
      now += 30_001;
      const recovered = await app.inject({ method: 'POST', url: '/login' });
      assert.equal(recovered.statusCode, 200);
    } finally {
      await app.close();
    }
  });

  it('Redis ベースのレート制限が Lua スクリプトの評価結果に応じて判定する', async () => {
    let counter = 0;
    const mockRedis: RedisHealthClient = {
      status: 'ready',
      async connect() {},
      async ping() {
        return 'PONG';
      },
      async eval(_script, _numKeys, _key, windowMs) {
        counter += 1;
        return [counter, Number(windowMs) - 5_000];
      },
      disconnect() {},
    };

    const limiter = createRedisRateLimiter(mockRedis, { maxAttempts: 1, windowMs: 60_000 });
    const ok = await limiter.consume('register', '192.168.50.10');
    assert.equal(ok.allowed, true);

    const denied = await limiter.consume('register', '192.168.50.10');
    assert.equal(denied.allowed, false);
    assert.equal(denied.retryAfterSeconds, 55);
  });

  it('Redis 障害時はフェイルオープンして家庭内ログインを継続可能にする', async () => {
    const brokenLimiter = {
      async consume(): Promise<never> {
        throw new Error('ECONNREFUSED');
      },
    };

    const app = Fastify({ logger: false });
    app.post('/login', { preHandler: requireRateLimit('login', brokenLimiter) }, async () => ({
      ok: true,
    }));

    try {
      const response = await app.inject({ method: 'POST', url: '/login' });
      assert.equal(response.statusCode, 200);
    } finally {
      await app.close();
    }
  });
});
