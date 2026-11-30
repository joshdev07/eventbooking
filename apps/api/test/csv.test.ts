import { describe, expect, it } from 'vitest';
import { guardFormula, parseCsv, toCsv } from '../src/lib/csv.js';
import { RateLimiter } from '../src/lib/rateLimit.js';

describe('parseCsv', () => {
  it('detects ; and , and strips the BOM', () => {
    const a = parseCsv('﻿Email;First_Name\nmax@example.com;Max\n');
    expect(a.delimiter).toBe(';');
    expect(a.headers).toEqual(['email', 'first_name']);
    expect(a.rows).toEqual([{ email: 'max@example.com', first_name: 'Max' }]);
    const b = parseCsv('email,company\r\nmax@example.com,"Muster, GmbH"\r\n');
    expect(b.delimiter).toBe(',');
    expect(b.rows[0]!.company).toBe('Muster, GmbH');
  });

  it('handles quotes, doubled quotes and newlines in fields', () => {
    const p = parseCsv('email;company\n"a@example.com";"Say ""hi""\nline2"\n\n');
    expect(p.rows).toEqual([{ email: 'a@example.com', company: 'Say "hi"\nline2' }]);
  });
});

describe('toCsv', () => {
  it('writes BOM, ; and Excel quoting; guards formulas (T-14)', () => {
    const out = toCsv(['a', 'b'], [['=1+1', 'x;y'], ['say "hi"', null], ['-5', '@cmd']]);
    expect(out.startsWith('﻿a;b\r\n')).toBe(true);
    expect(out).toContain("'=1+1;\"x;y\"");
    expect(out).toContain('"say ""hi""";');
    expect(out).toContain("'-5;'@cmd");
    expect(guardFormula('+49 40')).toBe("'+49 40");
    expect(guardFormula('Beispiel GmbH')).toBe('Beispiel GmbH');
  });
});

describe('RateLimiter', () => {
  it('allows up to the limit per window, then reports the wait', () => {
    let now = 0;
    const rl = new RateLimiter(() => now);
    for (let i = 0; i < 10; i++) expect(rl.hit('ip', 10, 60_000)).toBe(0);
    expect(rl.hit('ip', 10, 60_000)).toBe(60);
    now = 30_000;
    expect(rl.hit('ip', 10, 60_000)).toBe(30);
    now = 60_001;
    expect(rl.hit('ip', 10, 60_000)).toBe(0);
  });
});
