import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildApp } from './app.js';

describe('アプリケーション構成（buildApp）', () => {
  it('CORS プリフライトでアップロード PUT・編集 PATCH・削除 DELETE をすべて許可する', async () => {
    const app = await buildApp({ logger: false, registerShutdownHook: false });
    try {
      for (const method of ['PUT', 'PATCH', 'DELETE']) {
        const response = await app.inject({
          method: 'OPTIONS',
          url: '/v1/uploads/test/content',
          headers: {
            origin: 'http://localhost:8081',
            'access-control-request-method': method,
            'access-control-request-headers': 'authorization,content-type',
          },
        });

        assert.equal(response.statusCode, 204);
        const allowed = String(response.headers['access-control-allow-methods'] ?? '');
        assert.ok(allowed.includes(method), `${method} が許可されていること: ${allowed}`);
      }
    } finally {
      await app.close();
    }
  });

  it('未認証で保護エンドポイントへアクセスすると 401 を返す', async () => {
    const app = await buildApp({ logger: false, registerShutdownHook: false });
    try {
      const response = await app.inject({ method: 'GET', url: '/v1/me' });
      assert.equal(response.statusCode, 401);
    } finally {
      await app.close();
    }
  });
});
