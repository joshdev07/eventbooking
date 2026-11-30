import { describe, expect, it } from 'vitest';
import { INVITE_CODE_ALPHABET, TOKEN_PATTERN } from '@event-pass/schema/constants';
import {
  crockfordBase32,
  newApiKey,
  newInviteCode,
  newStaffSessionToken,
  newToken,
  redactToken,
  sha256Hex,
} from '../src/lib/tokens.js';
import { uuidv7 } from '../src/lib/ids.js';

describe('tokens', () => {
  it('encodes 16 bytes as 26 Crockford chars', () => {
    expect(crockfordBase32(new Uint8Array(16))).toBe('0'.repeat(26));
    expect(crockfordBase32(new Uint8Array(16).fill(255))).toHaveLength(26);
  });

  it('generates unique 26-char tokens', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const t = newToken();
      expect(t).toMatch(TOKEN_PATTERN);
      seen.add(t);
    }
    expect(seen.size).toBe(2000);
  });

  it('generates 8-char invite codes from the unambiguous alphabet', () => {
    for (let i = 0; i < 500; i++) {
      const code = newInviteCode();
      expect(code).toHaveLength(8);
      for (const ch of code) expect(INVITE_CODE_ALPHABET).toContain(ch);
    }
  });

  it('generates staff tokens and API keys with enough entropy', () => {
    expect(newStaffSessionToken()).toHaveLength(43);
    expect(newApiKey()).toMatch(/^ek_live_[A-Za-z0-9_-]{43}$/);
  });

  it('hashes and redacts', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(redactToken('7QJ3ZK0M4V8N2R5T9XWBC6D1HF')).toBe('7QJ3…');
  });
});

describe('uuidv7', () => {
  it('produces RFC 9562 v7 ids ordered by time', () => {
    const a = uuidv7(1_700_000_000_000);
    const b = uuidv7(1_700_000_000_001);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a < b).toBe(true);
  });
});
