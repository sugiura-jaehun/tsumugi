import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { describe, it } from 'node:test';
import {
  checkStorage,
  createDownloadToken,
  deleteObjectIfWritable,
  readDownloadToken,
  resolveStoragePath,
  storeObject,
  type StorageRoots,
} from './storage.js';

const TEST_SECRET = 'unit-test-secret-with-sufficient-length';

describe('ストレージ管理・署名 URL（storage）', () => {
  const roots: StorageRoots = {
    originalRoot: '/tmp/tsumugi-test-original',
    derivedRoot: '/tmp/tsumugi-test-derived',
  };

  it('カテゴリに応じて原本ルートと変換済みルートへ正しく振り分ける', () => {
    // Given: 原本系 (original / live) と変換済み系 (processed / thumbnails) の 4 カテゴリのキー
    const originalKey = 'family-1/original/item.heic';
    const liveKey = 'family-1/live/item.mov';
    const processedKey = 'family-1/processed/item.jpg';
    const thumbnailKey = 'family-1/thumbnails/item.jpg';

    // When: それぞれの論理キーを物理パスへ解決する
    const originalPath = resolveStoragePath(originalKey, roots);
    const livePath = resolveStoragePath(liveKey, roots);
    const processedPath = resolveStoragePath(processedKey, roots);
    const thumbnailPath = resolveStoragePath(thumbnailKey, roots);

    // Then: 原本系は originalRoot、変換済み系は derivedRoot 配下のパスへ解決される
    assert.equal(originalPath, join(roots.originalRoot, originalKey));
    assert.equal(livePath, join(roots.originalRoot, liveKey));
    assert.equal(processedPath, join(roots.derivedRoot, processedKey));
    assert.equal(thumbnailPath, join(roots.derivedRoot, thumbnailKey));
  });

  it('パストラバーサルや許可外ディレクトリのキーを拒否する', () => {
    // Given: 親ディレクトリ参照・未知カテゴリ・階層数不一致・空文字の不正キー群
    const invalidKeys = [
      '../original/secret.jpg',
      'family-1/original/../../etc/passwd',
      'family-1/unknown/item.jpg',
      'family-1/original',
      'family-1/original/sub/item.jpg',
      '',
    ];

    for (const invalidKey of invalidKeys) {
      // When: 不正キーのパス解決を試みる
      const resolveAction = () => resolveStoragePath(invalidKey, roots);

      // Then: 例外が送出されてアクセスが拒否される
      assert.throws(resolveAction);
    }
  });

  it('HMAC 署名付きダウンロードトークンの検証・期限切れ・改ざん検知が機能する', () => {
    // Given: 変換済み画像キーに対して 60 秒有効で発行した署名トークンと改ざんトークン
    const issuedAt = 1_700_000_000_000;
    const token = createDownloadToken('family-1/processed/photo.jpg', {
      now: issuedAt,
      ttlMs: 60_000,
      secret: TEST_SECRET,
    });
    const [payload, signature] = token.split('.');
    const tampered = `${payload}.${signature.startsWith('A') ? 'B' : 'A'}${signature.slice(1)}`;

    // When: 有効期限内のトークンを検証する
    const verifiedKey = readDownloadToken(token, {
      now: issuedAt + 30_000,
      secret: TEST_SECRET,
      roots,
    });

    // Then: 元のキーが復元され、期限切れ・署名改ざん・原本カテゴリへの署名発行はすべて拒否される
    assert.equal(verifiedKey, 'family-1/processed/photo.jpg');
    assert.throws(() =>
      readDownloadToken(token, { now: issuedAt + 60_001, secret: TEST_SECRET, roots }),
    );
    assert.throws(() =>
      readDownloadToken(tampered, { now: issuedAt + 1_000, secret: TEST_SECRET, roots }),
    );
    assert.throws(() =>
      createDownloadToken('family-1/original/photo.heic', { secret: TEST_SECRET, roots }),
    );
    assert.throws(() =>
      createDownloadToken('family-1/live/photo.mov', { secret: TEST_SECRET, roots }),
    );
  });

  it('storeObject は予定サイズ一致時のみ配置し、超過・不足時は一時ファイルを残さない', async () => {
    // Given: 一時ディレクトリ上に用意した原本・変換済みストレージルート
    const tempBase = await mkdtemp(join(tmpdir(), 'tsumugi-storage-test-'));
    const tempRoots: StorageRoots = {
      originalRoot: join(tempBase, 'original'),
      derivedRoot: join(tempBase, 'derived'),
    };
    const payload = Buffer.from('hello tsumugi');

    try {
      // When: 正常サイズの保存、サイズ超過 (413)・不足 (400) の保存、削除、疎通検査を順に実行する
      await storeObject(
        'family-1/original/sample.jpg',
        Readable.from([payload]),
        payload.length,
        tempRoots,
      );

      await assert.rejects(
        () =>
          storeObject(
            'family-1/original/too-large.jpg',
            Readable.from([Buffer.from('1234567890')]),
            4,
            tempRoots,
          ),
        { statusCode: 413 },
      );

      await assert.rejects(
        () =>
          storeObject(
            'family-1/original/too-small.jpg',
            Readable.from([Buffer.from('12')]),
            10,
            tempRoots,
          ),
        { statusCode: 400 },
      );

      const savedBytes = await readFile(join(tempRoots.originalRoot, 'family-1/original/sample.jpg'));
      const remainingBeforeDelete = await readdir(join(tempRoots.originalRoot, 'family-1/original'));
      const deletedExisting = await deleteObjectIfWritable('family-1/original/sample.jpg', tempRoots);
      const deletedMissing = await deleteObjectIfWritable('family-1/original/missing.jpg', tempRoots);
      const remainingAfterDelete = await readdir(join(tempRoots.originalRoot, 'family-1/original'));

      await mkdir(tempRoots.derivedRoot, { recursive: true });
      await checkStorage(tempRoots);
      const rootEntries = await readdir(tempRoots.originalRoot);

      // Then: 正常分のみ配置され、異常時やヘルスチェックの一時ファイルは一切残らない
      assert.deepEqual(savedBytes, payload);
      assert.deepEqual(remainingBeforeDelete, ['sample.jpg']);
      assert.equal(deletedExisting, true);
      assert.equal(deletedMissing, true);
      assert.deepEqual(remainingAfterDelete, []);
      assert.equal(rootEntries.some((entry) => entry.startsWith('.hata-health-')), false);
    } finally {
      await rm(tempBase, { recursive: true, force: true });
    }
  });
});
