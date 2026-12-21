import type { Locale } from '@event-pass/schema/constants';

const tag = (locale: Locale) => (locale === 'de' ? 'de-DE' : 'en-GB');
const noon = (day: string) => new Date(`${day}T12:00:00Z`);

/** "Mittwoch, 24. Februar 2027" / "Wednesday, 24 February 2027" for a calendar date (no timezone shift). */
export function formatDay(day: string, locale: Locale): string {
  try {
    return new Intl.DateTimeFormat(tag(locale), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(noon(day));
  } catch {
    return day;
  }
}

/** Day name for guests and the door team: the standard "Day 1" / "Tag 1" follows the language, own names stay as typed. */
export function formatDayLabel(label: string, locale: Locale): string {
  const n = /^(?:Day|Tag) (\d+)$/i.exec(label.trim())?.[1];
  return n ? `${locale === 'de' ? 'Tag' : 'Day'} ${n}` : label;
}

/** Parts for a date tile: "MI" / "24" / "Feb". */
export function dayParts(day: string, locale: Locale): { weekday: string; dayNumber: string; month: string } {
  try {
    const d = noon(day);
    const weekday = new Intl.DateTimeFormat(tag(locale), { weekday: 'short', timeZone: 'UTC' }).format(d).replace('.', '').toUpperCase();
    const month = new Intl.DateTimeFormat(tag(locale), { month: 'short', timeZone: 'UTC' }).format(d).replace('.', '');
    return { weekday, dayNumber: String(d.getUTCDate()), month };
  } catch {
    return { weekday: '', dayNumber: day.slice(8), month: day.slice(5, 7) };
  }
}

/** Event date range for the header: "24.–25. Februar 2027" / "24–25 February 2027" (one day: full date). */
export function formatDayRange(days: string[], locale: Locale): string {
  const sorted = [...days].sort();
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (!first || !last) return '';
  const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(tag(locale), { ...o, timeZone: 'UTC' }).format(noon(d));
  try {
    if (first === last) return fmt(first, { day: 'numeric', month: 'long', year: 'numeric' });
    if (first.slice(0, 7) === last.slice(0, 7)) {
      const a = noon(first).getUTCDate();
      const rest = fmt(last, { day: 'numeric', month: 'long', year: 'numeric' });
      return locale === 'de' ? `${a}.–${rest}` : `${a}–${rest}`;
    }
    return `${fmt(first, { day: 'numeric', month: 'short' })} – ${fmt(last, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  } catch {
    return `${first} – ${last}`;
  }
}

export function fullName(p: { first_name: string | null; last_name: string | null }): string {
  return [p.first_name, p.last_name].filter(Boolean).join(' ');
}
