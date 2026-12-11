import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { pgConfig, readCa } from '../src/db.js';

// Any well-formed PEM body works here: only the text handling is tested, not the certificate.
const BODY = 'A'.repeat(64) + 'B'.repeat(64) + 'C'.repeat(10);
const PEM = `-----BEGIN CERTIFICATE-----\n${'A'.repeat(64)}\n${'B'.repeat(64)}\n${'C'.repeat(10)}\n-----END CERTIFICATE-----\n`;

describe('DATABASE_SSL_CA', () => {
  it('reads a file path', () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'ca-')), 'ca.crt');
    writeFileSync(file, PEM);
    expect(readCa(file)).toBe(PEM);
  });

  it('takes PEM text, with or without its line breaks', () => {
    expect(readCa(PEM)).toBe(PEM);
    expect(readCa(PEM.replace(/\n/g, ' '))).toBe(PEM);
    expect(readCa(PEM.replace(/\n/g, '\\n'))).toBe(PEM);
    expect(readCa(`-----BEGIN CERTIFICATE-----${BODY}-----END CERTIFICATE-----`)).toBe(PEM);
  });

  it('keeps several certificates', () => {
    expect(readCa(PEM + PEM)).toBe(PEM + PEM);
  });

  it('rejects text without an END line', () => {
    expect(() => readCa(`-----BEGIN CERTIFICATE-----${BODY}`)).toThrow(/END CERTIFICATE/);
  });

  it('pgConfig uses the text and drops sslmode from the URL', () => {
    const cfg = pgConfig('postgresql://u:p@db.example.com:5432/x?sslmode=require', { DATABASE_SSL_CA: PEM });
    expect(cfg.ssl).toEqual({ ca: PEM, rejectUnauthorized: true });
    expect(cfg.connectionString).toBe('postgresql://u:p@db.example.com:5432/x');
  });
});
