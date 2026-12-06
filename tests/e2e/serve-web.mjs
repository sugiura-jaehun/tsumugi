import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';

/**
 * E2E テスト用に Expo Web のビルド成果物 (apps/ito/dist) を配信する軽量静的サーバー。
 */
const DIST_ROOT = resolve(process.cwd(), 'apps/ito/dist');
const PORT = Number(process.env.PORT ?? 8081);

const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const server = createServer(async (request, response) => {
  const urlPath = (request.url ?? '/').split('?')[0];
  const candidate = resolve(DIST_ROOT, `.${urlPath === '/' ? '/index.html' : urlPath}`);

  let filePath = join(DIST_ROOT, 'index.html');
  if (candidate.startsWith(DIST_ROOT)) {
    try {
      const info = await stat(candidate);
      if (info.isFile()) {
        filePath = candidate;
      }
    } catch {
      // SPA ルーティングは index.html へフォールバックする。
    }
  }

  const contentType = MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
  response.writeHead(200, { 'Content-Type': contentType });
  createReadStream(filePath).pipe(response);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`ito-web static server listening on http://0.0.0.0:${PORT}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
