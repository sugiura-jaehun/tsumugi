import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildApiPath, resolveApiBaseUrl } from './api.ts';

describe('API エンドポイント URL 解決（ito/config/api）', () => {
  it('未設定や空文字・空白のみの場合は localhost:3000 にフォールバックする', () => {
    assert.equal(resolveApiBaseUrl(undefined), 'http://localhost:3000');
    assert.equal(resolveApiBaseUrl(''), 'http://localhost:3000');
    assert.equal(resolveApiBaseUrl('   '), 'http://localhost:3000');
  });

  it('末尾スラッシュを除去し、先頭スラッシュの有無に関わらず正しい API パスを組み立てる', () => {
    const base = resolveApiBaseUrl('http://192.168.50.200:3000///');
    assert.equal(base, 'http://192.168.50.200:3000');
    assert.equal(buildApiPath('/v1/media', base), 'http://192.168.50.200:3000/v1/media');
    assert.equal(buildApiPath('v1/me', base), 'http://192.168.50.200:3000/v1/me');
  });
});
