import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import Fastify from 'fastify';
import { z } from 'zod';
import { AppError, registerErrorHandler } from './errors.js';

describe('共通エラーハンドラ（registerErrorHandler）', () => {
  async function createTestApp() {
    const app = Fastify({ logger: false });
    registerErrorHandler(app);

    app.post('/zod', async (request) => {
      z.object({ email: z.email('有効なメールアドレスを入力してください。') }).parse(request.body);
      return { ok: true };
    });

    app.get('/app-error', async () => {
      throw new AppError(409, 'すでに登録済みです。');
    });

    app.get('/fastify-4xx', async () => {
      const error = Object.assign(new Error('トークンが不正です。'), { statusCode: 401 });
      throw error;
    });

    app.get('/unexpected', async () => {
      throw new Error('sensitive internal db connection details');
    });

    return app;
  }

  it('ZodError を 400 Bad Request と最初の検証メッセージに変換する', async () => {
    // Given: Zod バリデーション付きのルートを持つ Fastify アプリ
    const app = await createTestApp();

    try {
      // When: 不正なメールアドレス形式で POST リクエストを送信する
      const response = await app.inject({
        method: 'POST',
        url: '/zod',
        payload: { email: 'invalid-email' },
      });

      // Then: 400 Bad Request と日本語の検証エラーメッセージが返る
      assert.equal(response.statusCode, 400);
      assert.deepEqual(response.json(), {
        message: '有効なメールアドレスを入力してください。',
      });
    } finally {
      await app.close();
    }
  });

  it('AppError を指定された HTTP ステータスコードとメッセージで返す', async () => {
    // Given: AppError(409) を送出するルートを持つ Fastify アプリ
    const app = await createTestApp();

    try {
      // When: 該当エンドポイントへリクエストを送信する
      const response = await app.inject({ method: 'GET', url: '/app-error' });

      // Then: 指定された 409 ステータスと利用者向けメッセージが返る
      assert.equal(response.statusCode, 409);
      assert.deepEqual(response.json(), { message: 'すでに登録済みです。' });
    } finally {
      await app.close();
    }
  });

  it('Fastify 起因の 4xx エラーはステータスとメッセージを保持して返す', async () => {
    // Given: statusCode: 401 を持つ Fastify エラーを送出するルート
    const app = await createTestApp();

    try {
      // When: 該当エンドポイントへリクエストを送信する
      const response = await app.inject({ method: 'GET', url: '/fastify-4xx' });

      // Then: 401 ステータスと元のメッセージが保持されて返る
      assert.equal(response.statusCode, 401);
      assert.deepEqual(response.json(), { message: 'トークンが不正です。' });
    } finally {
      await app.close();
    }
  });

  it('想定外の例外は 500 を返し、内部エラー詳細をレスポンスへ露出しない', async () => {
    // Given: 内部接続情報を含む想定外の Error を送出するルート
    const app = await createTestApp();

    try {
      // When: 該当エンドポイントへリクエストを送信する
      const response = await app.inject({ method: 'GET', url: '/unexpected' });

      // Then: 汎用メッセージの 500 が返り、内部エラー文字列は一切露出しない
      assert.equal(response.statusCode, 500);
      assert.deepEqual(response.json(), { message: 'サーバー内部でエラーが発生しました。' });
      assert.doesNotMatch(response.body, /sensitive internal/);
    } finally {
      await app.close();
    }
  });
});
