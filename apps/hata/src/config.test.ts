import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseConfig } from './config.js';

describe('環境変数設定（parseConfig）', () => {
  it('未指定項目に開発用の既定値が補完される', () => {
    // Given: 空の環境変数オブジェクト
    const emptyEnv = {};

    // When: 設定をパースする
    const parsed = parseConfig(emptyEnv);

    // Then: ローカル開発向けの既定値がすべて設定される
    assert.equal(parsed.NODE_ENV, 'development');
    assert.equal(parsed.PORT, 3000);
    assert.equal(parsed.HOST, '0.0.0.0');
    assert.equal(parsed.ORIGINAL_STORAGE_ROOT, '/storage');
    assert.equal(parsed.DERIVED_STORAGE_ROOT, '/derived');
    assert.equal(parsed.API_PUBLIC_ENDPOINT, 'http://localhost:3000');
  });

  it('旧環境変数 STORAGE_ROOT が ORIGINAL_STORAGE_ROOT にフォールバックされる', () => {
    // Given: 旧 STORAGE_ROOT のみ指定した環境と、新旧両方を指定した環境
    const legacyOnlyEnv = { STORAGE_ROOT: '/legacy-storage' };
    const bothEnv = {
      STORAGE_ROOT: '/legacy-storage',
      ORIGINAL_STORAGE_ROOT: '/new-storage',
    };

    // When: それぞれの環境変数をパースする
    const parsedLegacy = parseConfig(legacyOnlyEnv);
    const parsedOverridden = parseConfig(bothEnv);

    // Then: 未指定時は旧変数が使われ、両方指定時は ORIGINAL_STORAGE_ROOT が優先される
    assert.equal(parsedLegacy.ORIGINAL_STORAGE_ROOT, '/legacy-storage');
    assert.equal(parsedOverridden.ORIGINAL_STORAGE_ROOT, '/new-storage');
  });

  it('本番環境でデフォルトの JWT_SECRET のままだと検証エラーになる', () => {
    // Given: JWT_SECRET を変更していない production 環境変数
    const prodEnvWithDefaultSecret = { NODE_ENV: 'production' };

    // When: 本番環境として設定パースを試みる
    const parseAction = () => parseConfig(prodEnvWithDefaultSecret);

    // Then: デフォルトシークレット禁止エラーが送出される
    assert.throws(parseAction, /デフォルトの JWT_SECRET を使用できません/);
  });

  it('本番環境でも十分に長い独自の JWT_SECRET を設定すれば通過する', () => {
    // Given: 24 文字以上の独自 JWT_SECRET を持つ production 環境変数
    const validProdEnv = {
      NODE_ENV: 'production',
      JWT_SECRET: 'production-unique-random-secret-value',
    };

    // When: 設定をパースする
    const parsed = parseConfig(validProdEnv);

    // Then: 検証を通過し、指定した本番設定が返る
    assert.equal(parsed.NODE_ENV, 'production');
    assert.equal(parsed.JWT_SECRET, 'production-unique-random-secret-value');
  });

  it('短すぎる JWT_SECRET や不正なポート番号・URL を拒否する', () => {
    // Given: 文字数不足のシークレット・範囲外ポート・不正 URL の異常入力群
    const invalidEnvs = [
      { JWT_SECRET: 'too-short' },
      { PORT: '70000' },
      { API_PUBLIC_ENDPOINT: 'not-a-url' },
    ];

    for (const invalidEnv of invalidEnvs) {
      // When: 不正な環境変数マップで設定パースを試みる
      const parseAction = () => parseConfig(invalidEnv);

      // Then: バリデーションエラーが送出される
      assert.throws(parseAction);
    }
  });
});
