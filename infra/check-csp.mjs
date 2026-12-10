#!/usr/bin/env node
/**
 * After every web build: the Content-Security-Policy in infra/caddy/Caddyfile allows inline scripts
 * only by hash. This checks that every inline <script> in the built HTML has its hash in the CSP,
 * and that no page loads anything from another origin (briefing 2.2: no third-party scripts/fonts).
 * Also fails if the build contains anything that looks like a secret (T-54).
 *
 *   node infra/check-csp.mjs apps/app/dist
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: node infra/check-csp.mjs <web build dir>');
  process.exit(2);
}
const here = path.dirname(fileURLToPath(import.meta.url));
const caddy = readFileSync(path.join(here, 'caddy', 'Caddyfile'), 'utf8');
const csp = /Content-Security-Policy "([^"]+)"/.exec(caddy)?.[1] ?? '';

function walk(d) {
  return readdirSync(d).flatMap((f) => {
    const p = path.join(d, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const files = walk(dir);
const problems = [];
const hashes = new Set();

for (const f of files.filter((p) => p.endsWith('.html'))) {
  const html = readFileSync(f, 'utf8');
  for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
    const hash = `sha256-${createHash('sha256').update(m[1]).digest('base64')}`;
    hashes.add(hash);
    if (!csp.includes(`'${hash}'`)) problems.push(`${path.relative(dir, f)}: inline script not allowed by CSP (${hash})`);
  }
  for (const m of html.matchAll(/\b(?:src|href)="(https?:)?\/\/([^"/]+)/g)) {
    problems.push(`${path.relative(dir, f)}: external resource ${m[2]}`);
  }
}

// Secrets must never be in the client bundle (T-54).
const SECRET_PATTERNS = [/ek_live_[A-Za-z0-9_-]{20,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /postgres(?:ql)?:\/\/[^\s"']*:[^\s"'@]+@/, /DATABASE_URL/];
for (const f of files.filter((p) => /\.(js|html|json)$/.test(p))) {
  const text = readFileSync(f, 'utf8');
  for (const re of SECRET_PATTERNS) if (re.test(text)) problems.push(`${path.relative(dir, f)}: looks like a secret (${re})`);
}

console.log(`checked ${files.length} files; inline script hashes: ${[...hashes].join(', ') || 'none'}`);
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('OK: CSP covers all inline scripts, no external resources, no secrets in the build');
