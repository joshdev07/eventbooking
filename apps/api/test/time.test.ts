import { describe, expect, it } from 'vitest';
import { isoInZone, localDate } from '../src/lib/time.js';

const TZ = 'Europe/Berlin';

describe('time handling (6.5)', () => {
  it('uses the event timezone for the calendar day around midnight', () => {
    // 23:30 UTC on 23.02 is 00:30 on 24.02 in Berlin (CET, +01:00)
    expect(localDate(new Date('2027-02-23T23:30:00Z'), TZ)).toBe('2027-02-24');
    expect(localDate(new Date('2027-02-23T22:59:59Z'), TZ)).toBe('2027-02-23');
  });

  it('handles daylight saving (CEST, +02:00)', () => {
    expect(localDate(new Date('2027-07-01T22:30:00Z'), TZ)).toBe('2027-07-02');
    expect(isoInZone(new Date('2027-07-01T10:00:00Z'), TZ)).toBe('2027-07-01T12:00:00+02:00');
  });

  it('formats ISO 8601 with offset for exports', () => {
    expect(isoInZone(new Date('2027-02-24T09:42:11Z'), TZ)).toBe('2027-02-24T10:42:11+01:00');
    expect(isoInZone(new Date('2027-02-24T09:42:11Z'), 'UTC')).toBe('2027-02-24T09:42:11+00:00');
  });

  it('survives the DST switch night', () => {
    // 2027-03-28 02:00 CET -> 03:00 CEST
    expect(isoInZone(new Date('2027-03-28T00:59:59Z'), TZ)).toBe('2027-03-28T01:59:59+01:00');
    expect(isoInZone(new Date('2027-03-28T01:00:00Z'), TZ)).toBe('2027-03-28T03:00:00+02:00');
  });
});
