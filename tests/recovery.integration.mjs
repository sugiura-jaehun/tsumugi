import assert from 'node:assert/strict';
import postgres from 'postgres';

/**
 * 障害復旧テスト（tests/recovery.sh から 2 フェーズで呼び出される）。
 *
 * - `--prepare`: weaver 停止中に 3 回失敗カウント・stale worker による /ready=503・再キュー投入を検証
 * - 通常実行: 強制終了からの再起動後に全ジョブが ready へ復旧し /ready=200 に戻ることを検証
 */
const sql = postgres('postgres://tsumugi:integration-only@postgres:5432/tsumugi');
const READY_URL = 'http://hata:3000/ready';

try {
  if (process.argv.includes('--prepare')) {
    const failed = await sql`SELECT conversion_attempts FROM media WHERE status = 'failed'`;
    assert.equal(failed.length, 1);
    assert.equal(failed[0].conversion_attempts, 3, 'invalid input must be retried three times');

    await sql`UPDATE worker_health SET seen_at = now() - interval '60 seconds'`;
    const health = await fetch(READY_URL);
    assert.equal(health.status, 503);
    assert.equal((await health.json()).checks.worker, false);

    await sql`
      UPDATE media
      SET status = 'processing', conversion_attempts = 0, conversion_next_at = now()
      WHERE status = 'ready'
    `;
    console.log('PASS three failures, stale-worker health, durable jobs queued without weaver');
  } else {
    for (let attempt = 0; attempt < 120; attempt += 1) {
      const [{ count }] = await sql`
        SELECT count(*)::int AS count FROM media WHERE status = 'processing'
      `;
      if (count === 0) break;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }

    const [{ count }] = await sql`
      SELECT count(*)::int AS count FROM media WHERE status = 'ready'
    `;
    assert.equal(count, 5);
    assert.equal((await fetch(READY_URL)).status, 200);
    console.log('PASS all pending jobs recovered after worker restart, readiness restored');
  }
} finally {
  await sql.end();
}
