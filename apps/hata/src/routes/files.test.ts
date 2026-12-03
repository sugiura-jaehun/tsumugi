import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import Fastify from 'fastify';
import { createDownloadToken, openObject, readDownloadToken, type StorageRoots } from '../storage.js';
import { registerFileRoutes } from './files.js';

const TEST_SECRET = 'files-route-unit-test-secret-value';

describe('署名付きファイル配信 API（routes/files）', () => {
  async function withFixtureApp(
    fn: (ctx: { app: ReturnType<typeof Fastify>; token: string; body: Buffer }) => Promise<void>,
  ) {
    const tempBase = await mkdtemp(join(tmpdir(), 'tsumugi-files-route-test-'));
    const roots: StorageRoots = {
      originalRoot: join(tempBase, 'original'),
      derivedRoot: join(tempBase, 'derived'),
    };
    const key = 'family-1/processed/sample.mp4';
    const body = Buffer.from('0123456789abcdefghij');

    await mkdir(join(roots.derivedRoot, 'family-1/processed'), { recursive: true });
    await writeFile(join(roots.derivedRoot, key), body);

    const app = Fastify({ logger: false });
    registerFileRoutes(app, {
      readDownloadToken: (token) => readDownloadToken(token, { secret: TEST_SECRET, roots }),
      openObject: (targetKey) => openObject(targetKey, roots),
    });

    const token = createDownloadToken(key, { secret: TEST_SECRET });
    try {
      await fn({ app, token, body });
    } finally {
      await app.close();
      await rm(tempBase, { recursive: true, force: true });
    }
  }

  it('有効な署名トークンでファイル全体とキャッシュ・Range ヘッダを 200 で返す', async () => {
    await withFixtureApp(async ({ app, token, body }) => {
      const response = await app.inject({ method: 'GET', url: `/v1/files?token=${token}` });

      assert.equal(response.statusCode, 200);
      assert.equal(response.headers['content-type'], 'video/mp4');
      assert.equal(response.headers['accept-ranges'], 'bytes');
      assert.equal(response.headers['cache-control'], 'private, max-age=900');
      assert.deepEqual(response.rawPayload, body);
    });
  });

  it('Range ヘッダ指定時は該当バイト範囲を 206 Partial Content で返す', async () => {
    await withFixtureApp(async ({ app, token }) => {
      const response = await app.inject({
        method: 'GET',
        url: `/v1/files?token=${token}`,
        headers: { range: 'bytes=4-9' },
      });

      assert.equal(response.statusCode, 206);
      assert.equal(response.headers['content-range'], 'bytes 4-9/20');
      assert.equal(response.headers['content-length'], '6');
      assert.equal(response.body, '456789');
    });
  });

  it('範囲外の Range ヘッダには 416 Range Not Satisfiable を返す', async () => {
    await withFixtureApp(async ({ app, token }) => {
      const response = await app.inject({
        method: 'GET',
        url: `/v1/files?token=${token}`,
        headers: { range: 'bytes=50-' },
      });

      assert.equal(response.statusCode, 416);
      assert.equal(response.headers['content-range'], 'bytes */20');
    });
  });

  it('改ざんされたトークンや未指定クエリは 404 で拒否する', async () => {
    await withFixtureApp(async ({ app, token }) => {
      const tampered = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`;

      const badSig = await app.inject({ method: 'GET', url: `/v1/files?token=${tampered}` });
      assert.equal(badSig.statusCode, 404);

      const missing = await app.inject({ method: 'GET', url: '/v1/files' });
      assert.equal(missing.statusCode, 404);
    });
  });
});
