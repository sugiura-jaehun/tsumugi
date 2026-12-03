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
    const app = await createTestApp();
    try {
      const response = await app.inject({
        method: 'POST',
        url: '/zod',
        payload: { email: 'invalid-email' },
      });

      assert.equal(response.statusCode, 400);
      assert.deepEqual(response.json(), {
        message: '有効なメールアドレスを入力してください。',
      });
    } finally {
      await app.close();
    }
  });

  it('AppError を指定された HTTP ステータスコードとメッセージで返す', async () => {
    const app = await createTestApp();
    try {
      const response = await app.inject({ method: 'GET', url: '/app-error' });

      assert.equal(response.statusCode, 409);
      assert.deepEqual(response.json(), { message: 'すでに登録済みです。' });
    } finally {
      await app.close();
    }
  });

  it('Fastify 起因の 4xx エラーはステータスとメッセージを保持して返す', async () => {
    const app = await createTestApp();
    try {
      const response = await app.inject({ method: 'GET', url: '/fastify-4xx' });

      assert.equal(response.statusCode, 401);
      assert.deepEqual(response.json(), { message: 'トークンが不正です。' });
    } finally {
      await app.close();
    }
  });

  it('想定外の例外は 500 を返し、内部エラー詳細をレスポンスへ露出しない', async () => {
    const app = await createTestApp();
    try {
      const response = await app.inject({ method: 'GET', url: '/unexpected' });

      assert.equal(response.statusCode, 500);
      assert.deepEqual(response.json(), { message: 'サーバー内部でエラーが発生しました。' });
      assert.doesNotMatch(response.body, /sensitive internal/);
    } finally {
      await app.close();
    }
  });
});
