import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkRedis, closeQueue, type RedisHealthClient } from './queue.js';

describe('Redis 疎通管理クライアント（queue）', () => {
  it('未接続 (wait) 状態では connect を経てから ping を実行する', async () => {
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

    assert.equal(await checkRedis(mockClient), 'PONG');
    assert.equal(await checkRedis(mockClient), 'PONG');
    await closeQueue(mockClient);

    assert.deepEqual(calls, ['connect', 'ping', 'ping', 'disconnect']);
  });
});
