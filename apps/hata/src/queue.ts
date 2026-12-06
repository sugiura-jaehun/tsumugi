import { Redis } from 'ioredis';
import { config } from './config.js';

/**
 * Redis 接続の最小インターフェース（単体テストでの差し替え用）。
 */
export type RedisHealthClient = {
  readonly status: string;
  connect: () => Promise<unknown>;
  ping: () => Promise<string>;
  eval: (script: string, numKeys: number, ...args: Array<string | number>) => Promise<unknown>;
  disconnect: () => void;
};

/**
 * Redis クライアント（認証レート制限および `/ready` インフラ疎通監視用）。
 *
 * 変換ジョブの正本は PostgreSQL の `media` テーブルにあるため、Redis 一時停止中も
 * ジョブは失われない。未接続時のコマンドが長時間ハングしないよう短タイムアウトを設定する。
 */
export const redis: RedisHealthClient = new Redis(config.REDIS_URL, {
  lazyConnect: true,
  connectTimeout: 1000,
  maxRetriesPerRequest: 1,
  commandTimeout: 2000,
  enableOfflineQueue: false,
});

// 接続断イベントで未処理例外にならないようエラーハンドラを登録する（失敗は呼び出し側で扱う）。
(redis as Redis).on('error', () => {});

/**
 * 未接続（`wait`）状態であれば接続を確立してから `PING` を実行する。
 */
export async function checkRedis(client: RedisHealthClient = redis): Promise<string> {
  if (client.status === 'wait') {
    await client.connect();
  }
  return client.ping();
}

export async function closeQueue(client: RedisHealthClient = redis): Promise<void> {
  client.disconnect();
}
