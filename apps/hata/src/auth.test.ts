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
    // Given: 平文パスワードから生成した scrypt ハッシュ
    const hash = await hashPassword('correct-horse-battery');

    // When: 正しいパスワードと誤ったパスワードのそれぞれで照合する
    const matched = await verifyPassword('correct-horse-battery', hash);
    const mismatched = await verifyPassword('wrong-password', hash);

    // Then: 正しいパスワードのみ true、誤ったパスワードは false になる
    assert.equal(matched, true);
    assert.equal(mismatched, false);
  });

  it('同じパスワードでもソルトが毎回異なるため別ハッシュになる', async () => {
    // Given: 同一の平文パスワード
    const plain = 'same-password-123';

    // When: パスワードハッシュ化を 2 回実行する
    const first = await hashPassword(plain);
    const second = await hashPassword(plain);

    // Then: ランダムソルトにより異なるハッシュ文字列が生成される
    assert.notEqual(first, second);
  });

  it('壊れたハッシュ形式や長さ不正、未登録ユーザー（undefined）でも例外を投げず false を返す', async () => {
    // Given: 区切り文字欠落・鍵長不正のハッシュおよび未登録ユーザー (undefined)
    const malformed = 'malformed';
    const shortDigest = 'salt:deadbeef';

    // When: それぞれに対してパスワード検証を実行する
    const malformedResult = await verifyPassword('anything', malformed);
    const shortDigestResult = await verifyPassword('anything', shortDigest);
    const missingUserResult = await verifyPasswordConstantTime('anything', undefined);

    // Then: いずれも例外を送出せず安全に false を返す
    assert.equal(malformedResult, false);
    assert.equal(shortDigestResult, false);
    assert.equal(missingUserResult, false);
  });

  it('招待コードは誤読しやすい文字を除いた 8 文字で生成される', () => {
    // Given: 100 回分の招待コード生成試行
    const sampleCount = 100;

    // When: 招待コードを連続生成する
    const codes = Array.from({ length: sampleCount }, () => newInviteCode());

    // Then: すべて 8 文字かつ 0/O/1/I を含まない許可文字のみで構成される
    for (const code of codes) {
      assert.equal(code.length, 8);
      assert.match(code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
      assert.doesNotMatch(code, /[0O1I]/);
    }
  });

  it('招待コードハッシュは決定的な SHA-256 16進文字列になる', () => {
    // Given: 同一の招待コード文字列
    const inviteCode = 'ABCD2345';

    // When: 招待コードのハッシュ化を 2 回実行する
    const first = hashInviteCode(inviteCode);
    const second = hashInviteCode(inviteCode);

    // Then: 同じ 64 文字の SHA-256 16進ダイジェストが返る
    assert.equal(first, second);
    assert.match(first, /^[0-9a-f]{64}$/);
  });
});
