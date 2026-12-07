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
    // Given: 30 秒ウィンドウで最大 2 回まで許可するレート制限付きのエンドポイント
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
      // When: 同一 IP から連続して 3 回リクエストを送り、さらに 30 秒経過後に再送する
      const first = await app.inject({ method: 'POST', url: '/login' });
      const second = await app.inject({ method: 'POST', url: '/login' });
      const blocked = await app.inject({ method: 'POST', url: '/login' });
      now += 30_001;
      const recovered = await app.inject({ method: 'POST', url: '/login' });

      // Then: 2 回目までは 200、3 回目は 429 + Retry-After、時間経過後は再び 200 になる
      assert.equal(first.statusCode, 200);
      assert.equal(second.statusCode, 200);
      assert.equal(blocked.statusCode, 429);
      assert.equal(blocked.headers['retry-after'], '30');
      assert.equal(recovered.statusCode, 200);
    } finally {
      await app.close();
    }
  });

  it('Redis ベースのレート制限が Lua スクリプトの評価結果に応じて判定する', async () => {
    // Given: 呼び出しごとにカウンタをインクリメントして残り TTL 55 秒を返す Redis モック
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

    // When: 上限 1 回に対して同じクライアントから 2 回 consume を呼び出す
    const ok = await limiter.consume('register', '192.168.50.10');
    const denied = await limiter.consume('register', '192.168.50.10');

    // Then: 1 回目は許可され、2 回目は拒否されて残り秒数 55 が返る
    assert.equal(ok.allowed, true);
    assert.equal(denied.allowed, false);
    assert.equal(denied.retryAfterSeconds, 55);
  });

  it('Redis 障害時はフェイルオープンして家庭内ログインを継続可能にする', async () => {
    // Given: 接続エラー (ECONNREFUSED) を送出する異常状態のレート制限器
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
      // When: Redis 停止中にログインエンドポイントへリクエストを送る
      const response = await app.inject({ method: 'POST', url: '/login' });

      // Then: 500 で落ちずフェイルオープンにより 200 で処理が継続される
      assert.equal(response.statusCode, 200);
    } finally {
      await app.close();
    }
  });
});
