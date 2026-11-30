/**
 * 単一バイト範囲の HTTP Range ヘッダ解析結果。
 *
 * - `full`: Range 未指定、または複数レンジ / If-Range 付きなど単一レンジ対象外のため全体返却
 * - `partial`: 206 Partial Content で返却可能な有効レンジ
 * - `unsatisfiable`: 416 Range Not Satisfiable を返すべき範囲外指定
 */
export type ByteRangeResult =
  | { kind: 'full' }
  | { kind: 'partial'; start: number; end: number }
  | { kind: 'unsatisfiable' };

const SINGLE_BYTE_RANGE_PATTERN = /^bytes=(\d*)-(\d*)$/;

/**
 * HTTP `Range` ヘッダを解析し、ファイル配信時の応答範囲を決定する。
 *
 * RFC 9110 の単一レンジ（`bytes=start-end` / `bytes=start-` / `bytes=-suffix`）に対応する。
 * 複数レンジや `If-Range` 付きリクエストは安全側として全体配信（`full`）へフォールバックする。
 */
export function parseByteRange(
  rangeHeader: string | undefined,
  totalSize: number,
  hasIfRange = false,
): ByteRangeResult {
  if (!rangeHeader || hasIfRange) {
    return { kind: 'full' };
  }

  const match = SINGLE_BYTE_RANGE_PATTERN.exec(rangeHeader);
  if (!match) {
    return { kind: 'full' };
  }

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) {
    return { kind: 'unsatisfiable' };
  }

  if (totalSize <= 0) {
    return { kind: 'unsatisfiable' };
  }

  let start: number;
  let end: number;

  if (!rawStart) {
    // suffix-byte-range-spec (`bytes=-N`): 末尾から N バイトを取得する。
    const suffixLength = Number(rawEnd);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) {
      return { kind: 'unsatisfiable' };
    }
    start = Math.max(0, totalSize - suffixLength);
    end = totalSize - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd ? Math.min(Number(rawEnd), totalSize - 1) : totalSize - 1;
  }

  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    start > end ||
    start >= totalSize
  ) {
    return { kind: 'unsatisfiable' };
  }

  return { kind: 'partial', start, end };
}
