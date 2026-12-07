import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildApiPath, resolveApiBaseUrl } from './api.ts';

describe('API エンドポイント URL 解決（ito/config/api）', () => {
  it('未設定や空文字・空白のみの場合は localhost:3000 にフォールバックする', () => {
    // Given: 未設定・空文字・空白のみの環境変数値
    const emptyInputs = [undefined, '', '   '] as const;

    for (const raw of emptyInputs) {
      // When: ベース URL を解決する
      const resolved = resolveApiBaseUrl(raw);

      // Then: ローカル開発用の既定 URL にフォールバックする
      assert.equal(resolved, 'http://localhost:3000');
    }
  });

  it('末尾スラッシュを除去し、先頭スラッシュの有無に関わらず正しい API パスを組み立てる', () => {
    // Given: 末尾に複数スラッシュが付いた LAN 向けベース URL
    const rawBaseUrl = 'http://192.168.50.200:3000///';

    // When: ベース URL を正規化し、先頭スラッシュあり・なしの両方でパスを結合する
    const base = resolveApiBaseUrl(rawBaseUrl);
    const withLeadingSlash = buildApiPath('/v1/media', base);
    const withoutLeadingSlash = buildApiPath('v1/me', base);

    // Then: 二重スラッシュのない正規化されたエンドポイント URL が組み立てられる
    assert.equal(base, 'http://192.168.50.200:3000');
    assert.equal(withLeadingSlash, 'http://192.168.50.200:3000/v1/media');
    assert.equal(withoutLeadingSlash, 'http://192.168.50.200:3000/v1/me');
  });
});
