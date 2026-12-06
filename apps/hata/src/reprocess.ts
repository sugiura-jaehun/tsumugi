import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from './db/client.js';
import { verifyObject } from './storage.js';

/**
 * 既存の ready / failed メディアを変換キューへ再登録する運用メンテナンス CLI。
 *
 * デフォルトでは原本の存在確認と対象件数の表示のみ行う（ドライラン）。
 * 実際にステータスを `processing` へ戻すには `--apply` を明示する。
 */
export type ReprocessTargetRow = {
  id: string;
  kind: 'image' | 'video';
  original_key: string;
  paired_video_key: string | null;
  status: string;
};

export type ReprocessDeps = {
  listEligible: () => Promise<ReprocessTargetRow[]>;
  verifyObject: (key: string) => Promise<unknown>;
  claimForProcessing: (id: string, expectedStatus: string) => Promise<boolean>;
  log?: (message: string) => void;
};

const defaultDeps: ReprocessDeps = {
  async listEligible() {
    return sql<ReprocessTargetRow[]>`
      SELECT id, kind, original_key, paired_video_key, status
      FROM media
      WHERE status IN ('ready', 'failed')
      ORDER BY created_at
    `;
  },
  verifyObject: (key) => verifyObject(key),
  async claimForProcessing(id, expectedStatus) {
    // 実行中に他処理で状態が変わったレコードを上書きしないよう現在の status を条件に含める。
    const claimed = await sql`
      UPDATE media
      SET status = 'processing',
          conversion_attempts = 0,
          conversion_next_at = now(),
          updated_at = now()
      WHERE id = ${id} AND status = ${expectedStatus}
      RETURNING id
    `;
    return claimed.length > 0;
  },
  log: (message) => console.log(message),
};

export async function runReprocess(
  options: { apply: boolean },
  overrides: Partial<ReprocessDeps> = {},
): Promise<{ eligible: number; enqueued: number }> {
  const deps: ReprocessDeps = { ...defaultDeps, ...overrides };
  const rows = await deps.listEligible();

  deps.log?.(
    `${rows.length} items eligible. ${options.apply ? 'Enqueuing conversions.' : 'Dry run; pass --apply to enqueue.'}`,
  );

  let enqueued = 0;
  for (const row of rows) {
    try {
      await deps.verifyObject(row.original_key);
      if (row.paired_video_key) {
        await deps.verifyObject(row.paired_video_key);
      }
    } catch (error) {
      throw new Error(
        `Original file verification failed for media ${row.id} (${row.original_key}): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    if (!options.apply) continue;

    if (await deps.claimForProcessing(row.id, row.status)) {
      enqueued += 1;
    }
  }

  if (options.apply) {
    deps.log?.(`Enqueued ${enqueued} items for reprocessing.`);
  }

  return { eligible: rows.length, enqueued };
}

const isDirectExecution =
  Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  try {
    await runReprocess({ apply: process.argv.includes('--apply') });
  } finally {
    await sql.end();
  }
}
