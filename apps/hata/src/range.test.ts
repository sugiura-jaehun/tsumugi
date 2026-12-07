import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseByteRange, type ByteRangeResult } from './range.js';

describe('HTTP Byte Range 解析（range）', () => {
  it('Range 未指定や If-Range 併用時は全体配信 (full) を返す', () => {
    // Given: Range 未指定・If-Range 付き・複数レンジ指定の各ヘッダ条件
    const cases: Array<[string | undefined, boolean]> = [
      [undefined, false],
      ['bytes=0-9', true],
      ['bytes=0-9, 20-29', false],
    ];

    for (const [header, hasIfRange] of cases) {
      // When: 100 バイトのファイルに対して Range ヘッダを解析する
      const result = parseByteRange(header, 100, hasIfRange);

      // Then: 安全側として全体配信 (full) にフォールバックする
      assert.deepEqual(result, { kind: 'full' });
    }
  });

  it('開始・終了指定、開始のみ指定、末尾指定の各単一レンジを正しく解析する', () => {
    // Given: RFC 9110 準拠の有効な単一バイト範囲ヘッダと期待される開始・終了位置
    const cases: Array<[string, ByteRangeResult]> = [
      ['bytes=0-9', { kind: 'partial', start: 0, end: 9 }],
      ['bytes=10-', { kind: 'partial', start: 10, end: 99 }],
      ['bytes=-10', { kind: 'partial', start: 90, end: 99 }],
      ['bytes=50-999', { kind: 'partial', start: 50, end: 99 }],
      ['bytes=-500', { kind: 'partial', start: 0, end: 99 }],
    ];

    for (const [header, expected] of cases) {
      // When: 100 バイトのファイルに対して Range ヘッダを解析する
      const actual = parseByteRange(header, 100);

      // Then: 206 Partial Content 用の正確なバイト範囲が返る
      assert.deepEqual(actual, expected);
    }
  });

  it('範囲外・逆転・空指定・0 バイト対象には unsatisfiable (416) を返す', () => {
    // Given: 空範囲・サイズ超過・開始終了逆転・0 バイトファイルなどの不正条件
    const invalidCases: Array<[string, number]> = [
      ['bytes=-', 100],
      ['bytes=100-', 100],
      ['bytes=20-10', 100],
      ['bytes=-0', 100],
      ['bytes=0-0', 0],
    ];

    for (const [header, totalSize] of invalidCases) {
      // When: 不正または範囲外の条件で Range ヘッダを解析する
      const result = parseByteRange(header, totalSize);

      // Then: 416 Range Not Satisfiable を示す unsatisfiable が返る
      assert.deepEqual(result, { kind: 'unsatisfiable' });
    }
  });
});
