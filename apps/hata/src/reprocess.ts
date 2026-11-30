import { sql } from './db/client.js';
import { verifyObject } from './storage.js';

/**
 * 既存の ready / failed メディアを変換キューへ再登録する運用メンテナンス CLI。
 *
 * デフォルトでは原本の存在確認と対象件数の表示のみ行う（ドライラン）。
 * 実際にステータスを `processing` へ戻すには `--apply` を明示する。
 */
type ReprocessTargetRow = {
  id: string;
  kind: 'image' | 'video';
  original_key: string;
  paired_video_key: string | null;
  status: string;
};

const apply = process.argv.includes('--apply');

try {
  const rows = await sql<ReprocessTargetRow[]>`
    SELECT id, kind, original_key, paired_video_key, status
    FROM media
    WHERE status IN ('ready', 'failed')
    ORDER BY created_at
  `;

  console.log(
    `${rows.length} items eligible. ${apply ? 'Enqueuing conversions.' : 'Dry run; pass --apply to enqueue.'}`,
  );

  let enqueued = 0;
  for (const row of rows) {
    await verifyObject(row.original_key);
    if (row.paired_video_key) {
      await verifyObject(row.paired_video_key);
    }

    if (!apply) continue;

    // 実行中に他処理で状態が変わったレコードを上書きしないよう現在の status を条件に含める。
    const claimed = await sql`
      UPDATE media
      SET status = 'processing',
          conversion_attempts = 0,
          conversion_next_at = now(),
          updated_at = now()
      WHERE id = ${row.id} AND status = ${row.status}
      RETURNING id
    `;
    if (claimed.length > 0) {
      enqueued += 1;
    }
  }

  if (apply) {
    console.log(`Enqueued ${enqueued} items for reprocessing.`);
  }
} finally {
  await sql.end();
}
