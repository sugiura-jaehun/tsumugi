import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import { buildApp } from './app.js';
import { buildOpenApiDocument } from './openapi.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerFamilyRoutes } from './routes/family.js';
import { registerFileRoutes } from './routes/files.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerMediaRoutes } from './routes/media.js';
import { registerUploadRoutes } from './routes/uploads.js';

/** Fastify のパスパラメータ (:id) を OpenAPI 形式 ({id}) へ変換する。 */
function toOpenApiPath(url: string): string {
  return url.replace(/:([a-zA-Z0-9_]+)/g, '{$1}');
}

describe('OpenAPI / Swagger 仕様書（openapi）', () => {
  it('登録済みの全 HTTP ルートと OpenAPI paths が 1 対 1 で完全一致する', async () => {
    const registeredOperations = new Set<string>();
    const probeApp = Fastify({ logger: false });
    await probeApp.register(cors, { origin: true });
    await probeApp.register(jwt, { secret: 'openapi-consistency-check-secret' });

    probeApp.addHook('onRoute', (route) => {
      const methods = Array.isArray(route.method) ? route.method : [route.method];
      for (const method of methods) {
        const upper = method.toUpperCase();
        if (upper === 'HEAD' || upper === 'OPTIONS') continue;
        registeredOperations.add(`${upper} ${toOpenApiPath(route.url)}`);
      }
    });

    registerHealthRoutes(probeApp);
    registerFileRoutes(probeApp);
    registerAuthRoutes(probeApp);
    registerFamilyRoutes(probeApp);
    registerUploadRoutes(probeApp);
    registerMediaRoutes(probeApp);

    await probeApp.ready();
    await probeApp.close();

    const doc = buildOpenApiDocument();
    const documentedOperations = new Set<string>();
    for (const [path, item] of Object.entries((doc.paths ?? {}) as Record<string, Record<string, unknown>>)) {
      if (!item) continue;
      for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
        if (item[method]) {
          documentedOperations.add(`${method.toUpperCase()} ${path}`);
        }
      }
    }

    assert.deepEqual([...documentedOperations].sort(), [...registeredOperations].sort());
  });

  it('OpenAPI 内のすべての $ref 参照先が components に存在する', () => {
    const doc = buildOpenApiDocument();
    const schemas = new Set(Object.keys(doc.components?.schemas ?? {}));
    const responses = new Set(Object.keys(doc.components?.responses ?? {}));

    const json = JSON.stringify(doc);
    const refs = [...json.matchAll(/"\$ref":"#\/components\/(schemas|responses)\/([^"]+)"/g)];
    assert.ok(refs.length > 0);

    for (const [, section, name] of refs) {
      if (section === 'schemas') {
        assert.ok(schemas.has(name), `未定義の schema 参照: ${name}`);
      } else {
        assert.ok(responses.has(name), `未定義の response 参照: ${name}`);
      }
    }
  });

  it('GET /docs/json で OpenAPI 3.1 JSON、GET /docs/ で Swagger UI HTML が配信される', async () => {
    const app = await buildApp({ logger: false, registerShutdownHook: false });
    try {
      const jsonRes = await app.inject({ method: 'GET', url: '/docs/json' });
      assert.equal(jsonRes.statusCode, 200);
      const spec = jsonRes.json();
      assert.equal(spec.openapi, '3.1.0');
      assert.equal(spec.info.title, 'Tsumugi hata API');
      assert.ok(spec.paths['/v1/media/{id}']?.delete);

      const uiRes = await app.inject({ method: 'GET', url: '/docs/' });
      assert.equal(uiRes.statusCode, 200);
      assert.match(uiRes.body, /Swagger UI/i);
    } finally {
      await app.close();
    }
  });
});
