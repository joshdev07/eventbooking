/**
 * Token and code generation (briefing 4.3). CSPRNG only; nothing is derived from emails or ids.
 */
import { createHash, randomBytes, randomInt } from 'node:crypto';
import {
  API_KEY_PREFIX,
  CROCKFORD_ALPHABET,
  INVITE_CODE_ALPHABET,
  INVITE_CODE_LENGTH,
} from '@event-pass/schema/constants';

/** Crockford base32 of arbitrary bytes, no padding. 16 bytes -> 26 chars. */
export function crockfordBase32(bytes: Uint8Array): string {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD_ALPHABET[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) out += CROCKFORD_ALPHABET[(buffer << (5 - bits)) & 31];
  return out;
}

/** 128-bit random token, 26 chars Crockford base32. Used for invite_token and ticket_token. */
export function newToken(): string {
  return crockfordBase32(randomBytes(16));
}

/** 8-char invite code from the unambiguous alphabet (stored without hyphen). */
export function newInviteCode(): string {
  let code = '';
  for (let i = 0; i < INVITE_CODE_LENGTH; i++) {
    code += INVITE_CODE_ALPHABET[randomInt(INVITE_CODE_ALPHABET.length)];
  }
  return code;
}

/** 256-bit opaque bearer token for staff sessions (base64url). */
export function newStaffSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/** API key: ek_live_ + 256 bit random. Shown once; only the hash is stored. */
export function newApiKey(): string {
  return API_KEY_PREFIX + randomBytes(32).toString('base64url');
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** For logs: never write a full token; at most the first 4 chars. */
export function redactToken(token: string | undefined | null): string {
  if (!token) return '';
  return `${token.slice(0, 4)}…`;
}
