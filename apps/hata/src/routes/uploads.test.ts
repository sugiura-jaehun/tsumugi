import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import jwt from '@fastify/jwt';
import Fastify from 'fastify';
import { newId } from '../auth.js';
import { registerErrorHandler } from '../errors.js';
import {
  extractSafeExtension,
  registerUploadRoutes,
  type UploadingMediaRecord,
} from './uploads.js';

describe('アップロード API（routes/uploads）', () => {
  it('ファイル名から危険な文字を除いた安全な拡張子だけを抽出する', () => {
    // Given: 通常のファイル名・記号混入ファイル名・拡張子なしファイル名
    const cases = [
      ['IMG_0001.HEIC', '', '.HEIC'],
      ['weird../name.jp$g', '', '.jpg'],
      ['no-extension', '.mov', '.mov'],
    ] as const;

    for (const [fileName, fallback, expected] of cases) {
      // When: 安全な拡張子を抽出する
      const actual = extractSafeExtension(fileName, fallback);

      // Then: 英数字とドットのみで構成された拡張子（またはフォールバック値）が返る
      assert.equal(actual, expected);
    }
  });

  async function createUploadTestApp() {
    const familyId = newId();
    const authorId = newId();
    const records = new Map<
      string,
      UploadingMediaRecord & { familyId: string; authorId: string; status: string }
    >();
    const storedSizes = new Map<string, number>();

    const app = Fastify({ logger: false });
    await app.register(jwt, { secret: 'uploads-route-unit-test-secret-value' });
    app.addContentTypeParser(/^(image|video)\//, (_request, stream, done) => done(null, stream));
    registerErrorHandler(app);

    registerUploadRoutes(app, {
      async insertUploadingMedia(record) {
        records.set(record.id, {
          id: record.id,
          familyId: record.familyId,
          authorId: record.authorId,
          kind: record.kind,
          original_key: record.originalKey,
          byte_size: record.byteSize,
          paired_video_key: record.pairedVideoKey,
          paired_video_byte_size: record.pairedVideoByteSize,
          status: 'uploading',
        });
      },
      async findUploadingMedia(id, targetFamilyId, targetAuthorId) {
        const rec = records.get(id);
        if (
          !rec ||
          rec.familyId !== targetFamilyId ||
          rec.authorId !== targetAuthorId ||
          rec.status !== 'uploading'
        ) {
          return undefined;
        }
        return rec;
      },
      async markProcessing(id) {
        const rec = records.get(id);
        if (rec) rec.status = 'processing';
      },
      async storeObject(key, body) {
        let total = 0;
        for await (const chunk of body) {
          total += (chunk as Buffer).length;
        }
        storedSizes.set(key, total);
      },
      async verifyObject(key) {
        const size = storedSizes.get(key);
        if (size === undefined) throw new Error('ENOENT');
        return { ContentLength: size };
      },
    });

    const token = app.jwt.sign({ sub: authorId, familyId, role: 'member' });
    return { app, token, records, storedSizes };
  }

  it('Live Photo の 3 段階アップロード（開始 → 静止画 PUT → ペア動画 PUT → 完了）で processing へ遷移する', async () => {
    // Given: 認証済みユーザーと送信予定の静止画・ペア動画バイナリ
    const { app, token, records } = await createUploadTestApp();
    const photoBytes = Buffer.from('jpeg-binary');
    const liveBytes = Buffer.from('quicktime-binary');

    try {
      // When: アップロード開始 → 静止画 PUT → ペア動画 PUT → 完了確定を順に呼び出す
      const started = await app.inject({
        method: 'POST',
        url: '/v1/uploads',
        headers: { authorization: `Bearer ${token}` },
        payload: {
          fileName: 'IMG_1001.HEIC',
          contentType: 'image/heic',
          byteSize: photoBytes.length,
          pairedVideo: {
            fileName: 'IMG_1001.MOV',
            contentType: 'video/quicktime',
            byteSize: liveBytes.length,
          },
        },
      });
      const { mediaId, pairedVideoUploadUrl } = started.json();

      const putPhoto = await app.inject({
        method: 'PUT',
        url: `/v1/uploads/${mediaId}/content`,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'image/heic' },
        payload: photoBytes,
      });
      const putPaired = await app.inject({
        method: 'PUT',
        url: `/v1/uploads/${mediaId}/paired-content`,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'video/quicktime' },
        payload: liveBytes,
      });
      const completed = await app.inject({
        method: 'POST',
        url: `/v1/uploads/${mediaId}/complete`,
        headers: { authorization: `Bearer ${token}` },
      });

      // Then: 各ステップが成功し、レコードの状態が weaver 変換対象の processing へ遷移する
      assert.equal(started.statusCode, 201);
      assert.ok(pairedVideoUploadUrl);
      assert.equal(putPhoto.statusCode, 204);
      assert.equal(putPaired.statusCode, 204);
      assert.equal(completed.statusCode, 204);
      assert.equal(records.get(mediaId)?.status, 'processing');
    } finally {
      await app.close();
    }
  });

  it('動画に pairedVideo を指定したリクエストは 400 で拒否する', async () => {
    // Given: 本体が video/mp4 なのに pairedVideo を同時に指定した不正ペイロード
    const { app, token } = await createUploadTestApp();

    try {
      // When: POST /v1/uploads へリクエストを送る
      const response = await app.inject({
        method: 'POST',
        url: '/v1/uploads',
        headers: { authorization: `Bearer ${token}` },
        payload: {
          fileName: 'clip.mp4',
          contentType: 'video/mp4',
          byteSize: 100,
          pairedVideo: { fileName: 'pair.mov', contentType: 'video/quicktime', byteSize: 50 },
        },
      });

      // Then: 400 Bad Request で拒否される
      assert.equal(response.statusCode, 400);
    } finally {
      await app.close();
    }
  });

  it('ファイル未送信やサイズ不一致の complete は 409 を返し processing に進めない', async () => {
    // Given: 100 バイト予定でアップロード開始済みのメディアレコード
    const { app, token, records, storedSizes } = await createUploadTestApp();

    try {
      const started = await app.inject({
        method: 'POST',
        url: '/v1/uploads',
        headers: { authorization: `Bearer ${token}` },
        payload: { fileName: 'photo.jpg', contentType: 'image/jpeg', byteSize: 100 },
      });
      const { mediaId } = started.json();

      // When: 実ファイル未送信の状態と、予定と異なる 50 バイトが保存された状態で complete を呼ぶ
      const missing = await app.inject({
        method: 'POST',
        url: `/v1/uploads/${mediaId}/complete`,
        headers: { authorization: `Bearer ${token}` },
      });
      storedSizes.set(records.get(mediaId)!.original_key, 50);
      const mismatch = await app.inject({
        method: 'POST',
        url: `/v1/uploads/${mediaId}/complete`,
        headers: { authorization: `Bearer ${token}` },
      });

      // Then: いずれも 409 Conflict となり、status は uploading のまま維持される
      assert.equal(missing.statusCode, 409);
      assert.equal(mismatch.statusCode, 409);
      assert.equal(records.get(mediaId)?.status, 'uploading');
    } finally {
      await app.close();
    }
  });

  it('存在しないメディア ID への PUT / complete は 404 を返す', async () => {
    // Given: DB に登録されていない未知のメディア UUID
    const { app, token } = await createUploadTestApp();
    const unknownId = newId();

    try {
      // When: 未知の ID に対して complete を呼び出す
      const response = await app.inject({
        method: 'POST',
        url: `/v1/uploads/${unknownId}/complete`,
        headers: { authorization: `Bearer ${token}` },
      });

      // Then: 404 Not Found が返る
      assert.equal(response.statusCode, 404);
    } finally {
      await app.close();
    }
  });

  it('バイナリストリーム以外の Content-Type で PUT された場合でも 500 にならず 400 で拒否する', async () => {
    // Given: アップロード開始済みのメディア ID と application/json の不正 PUT ボディ
    const { app, token } = await createUploadTestApp();

    try {
      const started = await app.inject({
        method: 'POST',
        url: '/v1/uploads',
        headers: { authorization: `Bearer ${token}` },
        payload: { fileName: 'photo.jpg', contentType: 'image/jpeg', byteSize: 10 },
      });
      const { mediaId } = started.json();

      // When: 画像ストリームではなく JSON ペイロードを PUT /v1/uploads/:id/content へ送る
      const badPut = await app.inject({
        method: 'PUT',
        url: `/v1/uploads/${mediaId}/content`,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        payload: { invalid: true },
      });

      // Then: 500 内部エラーではなく 400 Bad Request として安全に拒否される
      assert.equal(badPut.statusCode, 400);
    } finally {
      await app.close();
    }
  });
});
