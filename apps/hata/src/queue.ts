import { Redis } from 'ioredis';
import { config } from './config.js';

/**
 * Redis 疎通監視用クライアント。
 *
 * 変換ジョブの正本は PostgreSQL の media テーブルだが、インフラ依存の異常を
 * `/ready` で即座に検知できるよう短タイムアウトのヘルスチェックを提供する。
 */
const redis = new Redis(config.REDIS_URL, {
  lazyConnect: true,
  maxRetriesPerRequest: 1,
  commandTimeout: 2000,
  enableOfflineQueue: false,
});

// 接続断イベントで未処理例外にならないようエラーハンドラを登録する（失敗は checkRedis で扱う）。
redis.on('error', () => {});

export async function checkRedis(): Promise<string> {
  // lazyConnect + enableOfflineQueue: false 環境では未接続時の初回 ping が即エラーになるため、
  // 接続確立を待ってから ping を実行する。
  if (redis.status === 'wait') {
    await redis.connect();
  }
  return redis.ping();
}

export async function closeQueue(): Promise<void> {
  redis.disconnect();
}
