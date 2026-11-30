import { buildApp } from './app.js';
import { config } from './config.js';
import { ensureStorage } from './storage.js';

/**
 * hata API サーバーのエントリポイント。
 * 起動時に両ストレージディレクトリの存在を確認し、SIGTERM / SIGINT での安全な停止を行う。
 */
await ensureStorage();

const app = await buildApp();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void app.close().finally(() => process.exit(0));
  });
}

await app.listen({ host: config.HOST, port: config.PORT });
