import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkRedis, closeQueue, type RedisHealthClient } from './queue.js';

describe('Redis 疎通管理クライアント（queue）', () => {
  it('未接続 (wait) 状態では connect を経てから ping を実行する', async () => {
    // Given: lazyConnect 直後の未接続 (wait) 状態を模擬した Redis クライアント
    const calls: string[] = [];
    let currentStatus = 'wait';
    const mockClient: RedisHealthClient = {
      get status() {
        return currentStatus;
      },
      async connect() {
        calls.push('connect');
        currentStatus = 'ready';
      },
      async ping() {
        calls.push('ping');
        return 'PONG';
      },
      async eval() {
        return [1, 60_000];
      },
      disconnect() {
        calls.push('disconnect');
      },
    };

    // When: 初回・2 回目の疎通確認と切断処理を順に呼び出す
    const firstPing = await checkRedis(mockClient);
    const secondPing = await checkRedis(mockClient);
    await closeQueue(mockClient);

    // Then: 初回のみ connect が呼ばれた後に ping が実行され、最後に disconnect される
    assert.equal(firstPing, 'PONG');
    assert.equal(secondPing, 'PONG');
    assert.deepEqual(calls, ['connect', 'ping', 'ping', 'disconnect']);
  });
});
