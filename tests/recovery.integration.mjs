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
    // Given: media.integration.mjs 実行完了直後で weaver が SIGKILL 停止された状態
    const failed = await sql`SELECT conversion_attempts FROM media WHERE status = 'failed'`;

    // When: worker_health の心拍時刻を 60 秒前に古びさせ、既存 ready メディアをすべて再変換待ちへ戻す
    await sql`UPDATE worker_health SET seen_at = now() - interval '60 seconds'`;
    const health = await fetch(READY_URL);
    const healthBody = await health.json();

    await sql`
      UPDATE media
      SET status = 'processing', conversion_attempts = 0, conversion_next_at = now()
      WHERE status = 'ready'
    `;

    // Then: 破損メディアの 3 回リトライ記録と、ワーカー停止時の /ready=503 検知が正しく機能している
    assert.equal(failed.length, 1);
    assert.equal(failed[0].conversion_attempts, 3, 'invalid input must be retried three times');
    assert.equal(health.status, 503);
    assert.equal(healthBody.checks.worker, false);
    console.log('PASS three failures, stale-worker health, durable jobs queued without weaver');
  } else {
    // Given: トランザクション実行中の SIGKILL 強制終了後に weaver が再起動された状態

    // When: 永続キュー上の processing ジョブがすべて消化されるまで待機し、状態と /ready を再取得する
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
    const readyResponse = await fetch(READY_URL);

    // Then: 取りこぼしなく全 5 件が ready に復帰し、/ready も 200 OK に回復している
    assert.equal(count, 5);
    assert.equal(readyResponse.status, 200);
    console.log('PASS all pending jobs recovered after worker restart, readiness restored');
  }
} finally {
  await sql.end();
}
