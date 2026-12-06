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
    assert.equal(
      resolveStoragePath('family-1/original/item.heic', roots),
      join(roots.originalRoot, 'family-1/original/item.heic'),
    );
    assert.equal(
      resolveStoragePath('family-1/live/item.mov', roots),
      join(roots.originalRoot, 'family-1/live/item.mov'),
    );
    assert.equal(
      resolveStoragePath('family-1/processed/item.jpg', roots),
      join(roots.derivedRoot, 'family-1/processed/item.jpg'),
    );
    assert.equal(
      resolveStoragePath('family-1/thumbnails/item.jpg', roots),
      join(roots.derivedRoot, 'family-1/thumbnails/item.jpg'),
    );
  });

  it('パストラバーサルや許可外ディレクトリのキーを拒否する', () => {
    for (const invalidKey of [
      '../original/secret.jpg',
      'family-1/original/../../etc/passwd',
      'family-1/unknown/item.jpg',
      'family-1/original',
      'family-1/original/sub/item.jpg',
      '',
    ]) {
      assert.throws(() => resolveStoragePath(invalidKey, roots));
    }
  });

  it('HMAC 署名付きダウンロードトークンの検証・期限切れ・改ざん検知が機能する', () => {
    const issuedAt = 1_700_000_000_000;
    const token = createDownloadToken('family-1/processed/photo.jpg', {
      now: issuedAt,
      ttlMs: 60_000,
      secret: TEST_SECRET,
    });

    assert.equal(
      readDownloadToken(token, { now: issuedAt + 30_000, secret: TEST_SECRET, roots }),
      'family-1/processed/photo.jpg',
    );

    // 有効期限切れを拒否
    assert.throws(() =>
      readDownloadToken(token, { now: issuedAt + 60_001, secret: TEST_SECRET, roots }),
    );

    // 署名改ざんを拒否
    const [payload, signature] = token.split('.');
    const tampered = `${payload}.${signature.startsWith('A') ? 'B' : 'A'}${signature.slice(1)}`;
    assert.throws(() =>
      readDownloadToken(tampered, { now: issuedAt + 1_000, secret: TEST_SECRET, roots }),
    );

    // 原本カテゴリ (original / live) への署名発行を拒否し、EXIF 付きの生ファイル露出を防ぐ
    assert.throws(() =>
      createDownloadToken('family-1/original/photo.heic', { secret: TEST_SECRET, roots }),
    );
    assert.throws(() =>
      createDownloadToken('family-1/live/photo.mov', { secret: TEST_SECRET, roots }),
    );
  });

  it('storeObject は予定サイズ一致時のみ配置し、超過・不足時は一時ファイルを残さない', async () => {
    const tempBase = await mkdtemp(join(tmpdir(), 'tsumugi-storage-test-'));
    const tempRoots: StorageRoots = {
      originalRoot: join(tempBase, 'original'),
      derivedRoot: join(tempBase, 'derived'),
    };

    try {
      const payload = Buffer.from('hello tsumugi');
      await storeObject(
        'family-1/original/sample.jpg',
        Readable.from([payload]),
        payload.length,
        tempRoots,
      );
      assert.deepEqual(
        await readFile(join(tempRoots.originalRoot, 'family-1/original/sample.jpg')),
        payload,
      );

      // サイズ超過時はエラーになり、一時ファイルが掃除される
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

      // サイズ不足時もエラーになり、一時ファイルが掃除される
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

      const files = await readdir(join(tempRoots.originalRoot, 'family-1/original'));
      assert.deepEqual(files, ['sample.jpg']);

      // 削除処理は実ファイルを消し、存在しないキーに対しても冪等に成功する
      assert.equal(await deleteObjectIfWritable('family-1/original/sample.jpg', tempRoots), true);
      assert.equal(await deleteObjectIfWritable('family-1/original/missing.jpg', tempRoots), true);
      assert.deepEqual(await readdir(join(tempRoots.originalRoot, 'family-1/original')), []);

      // checkStorage が両ディレクトリを確認し、プローブ用一時ファイルを残さないこと
      await mkdir(tempRoots.derivedRoot, { recursive: true });
      await checkStorage(tempRoots);
      const rootEntries = await readdir(tempRoots.originalRoot);
      assert.equal(rootEntries.some((entry) => entry.startsWith('.hata-health-')), false);
    } finally {
      await rm(tempBase, { recursive: true, force: true });
    }
  });
});
