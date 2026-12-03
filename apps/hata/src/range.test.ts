import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseByteRange } from './range.js';

describe('HTTP Byte Range 解析（range）', () => {
  it('Range 未指定や If-Range 併用時は全体配信 (full) を返す', () => {
    assert.deepEqual(parseByteRange(undefined, 100), { kind: 'full' });
    assert.deepEqual(parseByteRange('bytes=0-9', 100, true), { kind: 'full' });
    assert.deepEqual(parseByteRange('bytes=0-9, 20-29', 100), { kind: 'full' });
  });

  it('開始・終了指定、開始のみ指定、末尾指定の各単一レンジを正しく解析する', () => {
    assert.deepEqual(parseByteRange('bytes=0-9', 100), { kind: 'partial', start: 0, end: 9 });
    assert.deepEqual(parseByteRange('bytes=10-', 100), { kind: 'partial', start: 10, end: 99 });
    assert.deepEqual(parseByteRange('bytes=-10', 100), { kind: 'partial', start: 90, end: 99 });
    assert.deepEqual(parseByteRange('bytes=50-999', 100), { kind: 'partial', start: 50, end: 99 });
    assert.deepEqual(parseByteRange('bytes=-500', 100), { kind: 'partial', start: 0, end: 99 });
  });

  it('範囲外・逆転・空指定・0 バイト対象には unsatisfiable (416) を返す', () => {
    assert.deepEqual(parseByteRange('bytes=-', 100), { kind: 'unsatisfiable' });
    assert.deepEqual(parseByteRange('bytes=100-', 100), { kind: 'unsatisfiable' });
    assert.deepEqual(parseByteRange('bytes=20-10', 100), { kind: 'unsatisfiable' });
    assert.deepEqual(parseByteRange('bytes=-0', 100), { kind: 'unsatisfiable' });
    assert.deepEqual(parseByteRange('bytes=0-0', 0), { kind: 'unsatisfiable' });
  });
});
