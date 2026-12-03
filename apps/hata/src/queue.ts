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

export function checkRedis(): Promise<string> {
  return redis.ping();
}

export async function closeQueue(): Promise<void> {
  redis.disconnect();
}
