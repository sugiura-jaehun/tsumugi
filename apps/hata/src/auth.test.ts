import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  hashInviteCode,
  hashPassword,
  newInviteCode,
  verifyPassword,
  verifyPasswordConstantTime,
} from './auth.js';

describe('認証・暗号ユーティリティ（auth）', () => {
  it('パスワードのハッシュ化と検証が正しく動作する', async () => {
    const hash = await hashPassword('correct-horse-battery');

    assert.equal(await verifyPassword('correct-horse-battery', hash), true);
    assert.equal(await verifyPassword('wrong-password', hash), false);
  });

  it('同じパスワードでもソルトが毎回異なるため別ハッシュになる', async () => {
    const first = await hashPassword('same-password-123');
    const second = await hashPassword('same-password-123');

    assert.notEqual(first, second);
  });

  it('壊れたハッシュ形式や長さ不正、未登録ユーザー（undefined）でも例外を投げず false を返す', async () => {
    assert.equal(await verifyPassword('anything', 'malformed'), false);
    assert.equal(await verifyPassword('anything', 'salt:deadbeef'), false);
    assert.equal(await verifyPasswordConstantTime('anything', undefined), false);
  });

  it('招待コードは誤読しやすい文字を除いた 8 文字で生成される', () => {
    for (let i = 0; i < 100; i += 1) {
      const code = newInviteCode();
      assert.equal(code.length, 8);
      assert.match(code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
      assert.doesNotMatch(code, /[0O1I]/);
    }
  });

  it('招待コードハッシュは決定的な SHA-256 16進文字列になる', () => {
    const first = hashInviteCode('ABCD2345');
    const second = hashInviteCode('ABCD2345');

    assert.equal(first, second);
    assert.match(first, /^[0-9a-f]{64}$/);
  });
});
