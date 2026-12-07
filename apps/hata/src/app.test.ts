import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildApp } from './app.js';

describe('アプリケーション構成（buildApp）', () => {
  it('CORS プリフライトでアップロード PUT・編集 PATCH・削除 DELETE をすべて許可する', async () => {
    // Given: 本番同様のプラグインを登録した Fastify アプリと検証対象の HTTP メソッド群
    const app = await buildApp({ logger: false, registerShutdownHook: false });
    const targetMethods = ['PUT', 'PATCH', 'DELETE'] as const;

    try {
      for (const method of targetMethods) {
        // When: ブラウザからの CORS プリフライト (OPTIONS) リクエストを送信する
        const response = await app.inject({
          method: 'OPTIONS',
          url: '/v1/uploads/test/content',
          headers: {
            origin: 'http://localhost:8081',
            'access-control-request-method': method,
            'access-control-request-headers': 'authorization,content-type',
          },
        });

        // Then: 204 が返り、Access-Control-Allow-Methods に該当メソッドが含まれる
        assert.equal(response.statusCode, 204);
        const allowed = String(response.headers['access-control-allow-methods'] ?? '');
        assert.ok(allowed.includes(method), `${method} が許可されていること: ${allowed}`);
      }
    } finally {
      await app.close();
    }
  });

  it('未認証で保護エンドポイントへアクセスすると 401 を返す', async () => {
    // Given: 認証トークンを持たないリクエストと起動済みのアプリケーション
    const app = await buildApp({ logger: false, registerShutdownHook: false });

    try {
      // When: Authorization ヘッダなしで GET /v1/me を呼び出す
      const response = await app.inject({ method: 'GET', url: '/v1/me' });

      // Then: 401 Unauthorized で拒否される
      assert.equal(response.statusCode, 401);
    } finally {
      await app.close();
    }
  });

  it('ループバック（ローカル Nginx）からの X-Forwarded-For のみを信頼し、外部からの IP 偽装を無視する', async () => {
    // Given: クライアント IP を返す確認用エンドポイントを登録したアプリケーション
    const app = await buildApp({ logger: false, registerShutdownHook: false });
    app.get('/__test-client-ip', async (request) => ({ ip: request.ip }));

    try {
      // When: ループバック (127.0.0.1) 経由と LAN 端末 (192.168.50.99) 経由の双方から X-Forwarded-For を送信する
      const viaLocalNginx = await app.inject({
        method: 'GET',
        url: '/__test-client-ip',
        remoteAddress: '127.0.0.1',
        headers: { 'x-forwarded-for': '192.168.50.25' },
      });
      const spoofedFromLan = await app.inject({
        method: 'GET',
        url: '/__test-client-ip',
        remoteAddress: '192.168.50.99',
        headers: { 'x-forwarded-for': '10.0.0.1' },
      });

      // Then: ループバック経由のみ転送元 IP が採用され、LAN からの偽装ヘッダは無視される
      assert.equal(viaLocalNginx.json().ip, '192.168.50.25');
      assert.equal(spoofedFromLan.json().ip, '192.168.50.99');
    } finally {
      await app.close();
    }
  });
});
