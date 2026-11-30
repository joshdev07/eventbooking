import { describe, expect, it } from 'vitest';
import { formatInviteCode, formatInviteCodeInput, normalizeInviteCode, ticketTokenFromQrText } from './constants.js';

describe('normalizeInviteCode', () => {
  it('accepts lower case with and without hyphen (T-05)', () => {
    expect(normalizeInviteCode('abcd-efgh')).toBe('ABCDEFGH');
    expect(normalizeInviteCode('abcdefgh')).toBe('ABCDEFGH');
    expect(normalizeInviteCode(' ABCD EFGH ')).toBe('ABCDEFGH');
  });

  it('rejects ambiguous characters and wrong length', () => {
    expect(normalizeInviteCode('ABCD-EFG0')).toBeNull();
    expect(normalizeInviteCode('ABCD-EFGI')).toBeNull();
    expect(normalizeInviteCode('ABCD-EFGL')).toBeNull();
    expect(normalizeInviteCode('ABCD-EFG')).toBeNull();
  });

  it('formats while typing: caps, dash after 4, max 8, backspace and paste', () => {
    expect(formatInviteCodeInput('a')).toBe('A');
    expect(formatInviteCodeInput('abcd')).toBe('ABCD');
    expect(formatInviteCodeInput('abcde')).toBe('ABCD-E');
    expect(formatInviteCodeInput('ABCD-EFGH')).toBe('ABCD-EFGH');
    expect(formatInviteCodeInput('ABCD-EFGHX')).toBe('ABCD-EFGH');
    expect(formatInviteCodeInput('ABCD-')).toBe('ABCD'); // backspace over the 5th char removes the dash too
    expect(formatInviteCodeInput(' abcd efgh ')).toBe('ABCD-EFGH'); // paste with spaces
    expect(formatInviteCodeInput('ab.cd/ef_gh')).toBe('ABCD-EFGH');
    expect(formatInviteCodeInput('')).toBe('');
  });

  it('formats for display', () => {
    expect(formatInviteCode('ABCDEFGH')).toBe('ABCD-EFGH');
  });
});

describe('ticketTokenFromQrText', () => {
  const token = '5KZ2M9QWT3V7XN0RBC4DHF8J6A';

  it('reads the last path segment of the QR URL', () => {
    expect(ticketTokenFromQrText(`https://pass.example.org/t/${token}`)).toBe(token);
    expect(ticketTokenFromQrText(`https://pass.example.org/t/${token}/`)).toBe(token);
  });

  it('accepts a bare token', () => {
    expect(ticketTokenFromQrText(token.toLowerCase())).toBe(token);
  });

  it('rejects garbage (T-23)', () => {
    expect(ticketTokenFromQrText('https://other.example.com/hello')).toBeNull();
    expect(ticketTokenFromQrText('random text')).toBeNull();
    expect(ticketTokenFromQrText('')).toBeNull();
  });
});
