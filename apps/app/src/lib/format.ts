import type { Locale } from '@event-pass/schema/constants';

/** "Mittwoch, 24. Februar 2027" / "Wednesday, 24 February 2027" for a calendar date (no timezone shift). */
export function formatDay(day: string, locale: Locale): string {
  try {
    return new Intl.DateTimeFormat(locale === 'de' ? 'de-DE' : 'en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${day}T12:00:00Z`));
  } catch {
    return day;
  }
}

export function fullName(p: { first_name: string | null; last_name: string | null }): string {
  return [p.first_name, p.last_name].filter(Boolean).join(' ');
}
