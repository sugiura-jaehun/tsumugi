import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseConfig } from './config.js';

describe('環境変数設定（parseConfig）', () => {
  it('未指定項目に開発用の既定値が補完される', () => {
    const parsed = parseConfig({});

    assert.equal(parsed.NODE_ENV, 'development');
    assert.equal(parsed.PORT, 3000);
    assert.equal(parsed.HOST, '0.0.0.0');
    assert.equal(parsed.ORIGINAL_STORAGE_ROOT, '/storage');
    assert.equal(parsed.DERIVED_STORAGE_ROOT, '/derived');
    assert.equal(parsed.API_PUBLIC_ENDPOINT, 'http://localhost:3000');
  });

  it('旧環境変数 STORAGE_ROOT が ORIGINAL_STORAGE_ROOT にフォールバックされる', () => {
    const parsed = parseConfig({ STORAGE_ROOT: '/legacy-storage' });
    assert.equal(parsed.ORIGINAL_STORAGE_ROOT, '/legacy-storage');

    const overridden = parseConfig({
      STORAGE_ROOT: '/legacy-storage',
      ORIGINAL_STORAGE_ROOT: '/new-storage',
    });
    assert.equal(overridden.ORIGINAL_STORAGE_ROOT, '/new-storage');
  });

  it('本番環境でデフォルトの JWT_SECRET のままだと検証エラーになる', () => {
    assert.throws(
      () => parseConfig({ NODE_ENV: 'production' }),
      /デフォルトの JWT_SECRET を使用できません/,
    );
  });

  it('本番環境でも十分に長い独自の JWT_SECRET を設定すれば通過する', () => {
    const parsed = parseConfig({
      NODE_ENV: 'production',
      JWT_SECRET: 'production-unique-random-secret-value',
    });

    assert.equal(parsed.NODE_ENV, 'production');
    assert.equal(parsed.JWT_SECRET, 'production-unique-random-secret-value');
  });

  it('短すぎる JWT_SECRET や不正なポート番号・URL を拒否する', () => {
    assert.throws(() => parseConfig({ JWT_SECRET: 'too-short' }));
    assert.throws(() => parseConfig({ PORT: '70000' }));
    assert.throws(() => parseConfig({ API_PUBLIC_ENDPOINT: 'not-a-url' }));
  });
});
