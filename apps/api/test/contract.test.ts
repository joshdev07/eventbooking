/**
 * Contract test: the OpenAPI file (source of truth) and the implemented routes agree.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { parse } from 'yaml';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Db } from '../src/db.js';

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

const specPath = fileURLToPath(new URL('../../../packages/schema/openapi/openapi.yaml', import.meta.url));
const spec = parse(readFileSync(specPath, 'utf8')) as { paths: Record<string, Record<string, unknown>> };

/** OpenAPI `/a/{x}/b:c` -> Fastify `/a/:x/b::c` (literal colon escaped). */
const toFastify = (p: string) => p.replace(/:/g, '::').replace(/\{(\w+)\}/g, ':$1');

describe('OpenAPI contract', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL: 'postgres://unused' });
    app = await buildApp({ config, db: {} as Db, logger: false });
  });
  afterAll(async () => {
    await app.close();
  });

  const documented = Object.entries(spec.paths).flatMap(([path, ops]) =>
    METHODS.filter((m) => m in ops).map((m) => ({ method: m.toUpperCase(), path })),
  );

  it('documents a reasonable number of operations', () => {
    expect(documented.length).toBeGreaterThan(20);
  });

  it.each(documented)('$method $path is implemented', ({ method, path }) => {
    expect(app.hasRoute({ method: method as 'GET', url: toFastify(path) })).toBe(true);
  });

  it('every implemented /v1 route is documented', () => {
    const docSet = new Set(documented.map((d) => `${d.method} ${toFastify(d.path)}`));
    const implemented = app.routeList.filter((r) => r.url.startsWith('/v1/'));
    expect(implemented.length).toBeGreaterThan(15);
    const undocumented = implemented.filter((r) => !docSet.has(`${r.method} ${r.url}`)).map((r) => `${r.method} ${r.url}`);
    expect(undocumented).toEqual([]);
  });
});
