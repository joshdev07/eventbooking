import { useState, type ReactNode } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { Icon, type IconName } from './Icon';
import { Button, ErrorText, Text } from './ui';

/**
 * Own date and time pickers (admin portal): a field that opens a small window with a calendar or an
 * hour/minute grid, in the app's look, instead of the browser's built-in controls or typing by hand.
 * Values stay plain strings: dates as YYYY-MM-DD, times as HH:MM ('' = empty).
 */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^(\d{2}):(\d{2})$/;

function todayIso(): string {
  const t = new Date();
  return iso(t.getFullYear(), t.getMonth(), t.getDate());
}

/** "24 Feb 2027" (with weekday: "Wed, 24 Feb 2027"); the raw value if it is not a date. */
function shortDate(value: string, weekday = false): string {
  const m = DATE.exec(value);
  if (!m) return value;
  const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, 12));
  return new Intl.DateTimeFormat('en-GB', { ...(weekday ? { weekday: 'short' as const } : {}), day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(d);
}

/** The field itself: looks like a text field, opens the picker. */
function PickerField({ label, display, placeholder, icon, error, onOpen }: {
  label: string; display: string; placeholder: string; icon: IconName; error?: string | null; onOpen: () => void;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.space(0.75) }}>
      <Text variant="label" style={{ fontSize: theme.font.small }}>{label}</Text>
      <Pressable
        role="button"
        accessibilityLabel={display ? `${label}: ${display}` : label}
        onPress={onOpen}
        style={({ hovered }: { hovered?: boolean }) => ({
          minHeight: 52,
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.space(1),
          borderWidth: 1.5,
          borderColor: error ? theme.colors.danger : hovered ? theme.colors.primary : theme.colors.line,
          borderRadius: theme.radius.md,
          paddingHorizontal: theme.space(2),
          backgroundColor: theme.colors.card,
        })}
      >
        <Text style={{ flex: 1, color: display ? theme.colors.text : theme.colors.muted }} numberOfLines={1}>{display || placeholder}</Text>
        <Icon name={icon} size={20} color={theme.colors.muted} />
      </Pressable>
      {error ? <ErrorText>{error}</ErrorText> : null}
    </View>
  );
}

/** Small centred window over a dimmed page; closes on Escape (web) and on a click outside. */
function PickerWindow({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { theme } = useTheme();
  return (
    <Modal transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        accessibilityLabel="Close"
        onPress={onClose}
        style={{ flex: 1, backgroundColor: 'rgba(17,24,39,0.35)', alignItems: 'center', justifyContent: 'center', padding: theme.space(2) }}
      >
        <Pressable
          role="dialog"
          aria-label={title}
          onPress={() => undefined}
          style={[{ width: '100%', maxWidth: 340, backgroundColor: theme.colors.card, borderRadius: theme.radius.lg, padding: theme.space(2), gap: theme.space(1.5) }, theme.shadow]}
        >
          <Text variant="title">{title}</Text>
          {children}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** One square in a grid (calendar day, hour, minute). */
function Cell({ label, a11y, selected, marked, muted, disabled, onPress, width }: {
  label: string; a11y: string; selected?: boolean; marked?: boolean; muted?: boolean; disabled?: boolean; onPress: () => void; width: `${number}%`;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ width, padding: 2 }}>
      <Pressable
        role="button"
        accessibilityLabel={a11y}
        aria-selected={selected}
        disabled={disabled}
        onPress={onPress}
        style={({ hovered }: { hovered?: boolean }) => ({
          height: 38,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: theme.radius.sm,
          borderWidth: marked && !selected ? 1.5 : 0,
          borderColor: theme.colors.primary,
          backgroundColor: selected ? theme.colors.primary : hovered && !disabled ? theme.colors.primarySoft : 'transparent',
          opacity: disabled ? 0.35 : 1,
        })}
      >
        <Text style={{ fontWeight: selected ? '700' : '400', color: selected ? theme.colors.onPrimary : muted ? theme.colors.muted : theme.colors.text }}>{label}</Text>
      </Pressable>
    </View>
  );
}

export function DateField({ label, value, onChange, error, min, placeholder = 'Choose a date' }: {
  label: string;
  /** YYYY-MM-DD or ''. */
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  /** Earliest date that can be picked (YYYY-MM-DD). */
  min?: string;
  placeholder?: string;
}) {
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  const start = DATE.exec(value) ?? DATE.exec(min ?? '') ?? DATE.exec(todayIso())!;
  const [month, setMonth] = useState({ y: +start[1]!, m: +start[2]! - 1 });
  const today = todayIso();

  const openPicker = () => {
    const s = DATE.exec(value) ?? DATE.exec(min ?? '') ?? DATE.exec(today)!;
    setMonth({ y: +s[1]!, m: +s[2]! - 1 });
    setOpen(true);
  };
  const shift = (delta: number) =>
    setMonth(({ y, m }) => ({ y: y + Math.floor((m + delta) / 12), m: (((m + delta) % 12) + 12) % 12 }));

  // Six weeks from the Monday on or before the 1st, so the grid never changes height.
  const first = new Date(Date.UTC(month.y, month.m, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const cells = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(Date.UTC(month.y, month.m, 1 - lead + i));
    return { iso: iso(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()), day: d.getUTCDate(), inMonth: d.getUTCMonth() === month.m };
  });

  return (
    <>
      <PickerField label={label} display={DATE.test(value) ? shortDate(value) : value} placeholder={placeholder} icon="calendar" error={error} onOpen={openPicker} />
      {open ? (
        <PickerWindow title={label} onClose={() => setOpen(false)}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Pressable role="button" accessibilityLabel="Previous month" onPress={() => shift(-1)} style={{ padding: theme.space(1) }}>
              <Icon name="back" size={20} color={theme.colors.text} />
            </Pressable>
            <Text variant="label">{`${MONTHS[month.m]} ${month.y}`}</Text>
            <Pressable role="button" accessibilityLabel="Next month" onPress={() => shift(1)} style={{ padding: theme.space(1) }}>
              <Icon name="chevron" size={20} color={theme.colors.text} />
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {WEEKDAYS.map((w) => (
              <View key={w} style={{ width: '14.28%', alignItems: 'center', paddingBottom: 4 }}>
                <Text variant="muted" style={{ fontSize: theme.font.small }}>{w}</Text>
              </View>
            ))}
            {cells.map((c) => (
              <Cell
                key={c.iso}
                width="14.28%"
                label={String(c.day)}
                a11y={shortDate(c.iso, true)}
                selected={c.iso === value}
                marked={c.iso === today}
                muted={!c.inMonth}
                disabled={!!min && c.iso < min}
                onPress={() => {
                  onChange(c.iso);
                  setOpen(false);
                }}
              />
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: theme.space(1), justifyContent: 'flex-end' }}>
            {!min || today >= min ? (
              <Button label="Today" variant="ghost" onPress={() => {
                onChange(today);
                setOpen(false);
              }} />
            ) : null}
            <Button label="Cancel" variant="secondary" onPress={() => setOpen(false)} />
          </View>
        </PickerWindow>
      ) : null}
    </>
  );
}

const HOURS = Array.from({ length: 24 }, (_, h) => pad(h));
const MINUTES = Array.from({ length: 12 }, (_, i) => pad(i * 5));

export function TimeField({ label, value, onChange, error, placeholder = 'Choose a time', clearable = true }: {
  label: string;
  /** HH:MM or ''. */
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
  placeholder?: string;
  /** Offer "Clear" (for optional times). */
  clearable?: boolean;
}) {
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  const parsed = TIME.exec(value);
  const [hour, setHour] = useState(parsed?.[1] ?? '09');
  const [minute, setMinute] = useState(parsed?.[2] ?? '00');

  const openPicker = () => {
    const p = TIME.exec(value);
    setHour(p?.[1] ?? '09');
    // Times typed earlier may not be on a 5-minute step; keep them as they are.
    setMinute(p?.[2] ?? '00');
    setOpen(true);
  };

  return (
    <>
      <PickerField label={label} display={value} placeholder={placeholder} icon="clock" error={error} onOpen={openPicker} />
      {open ? (
        <PickerWindow title={label} onClose={() => setOpen(false)}>
          <Text variant="display" style={{ textAlign: 'center' }}>{`${hour}:${minute}`}</Text>
          <Text variant="muted" style={{ fontSize: theme.font.small }}>Hour</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {HOURS.map((h) => (
              <Cell key={h} width="16.66%" label={h} a11y={`${h} hours`} selected={h === hour} onPress={() => setHour(h)} />
            ))}
          </View>
          <Text variant="muted" style={{ fontSize: theme.font.small }}>Minutes</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {MINUTES.map((m) => (
              <Cell key={m} width="16.66%" label={m} a11y={`${m} minutes`} selected={m === minute} onPress={() => setMinute(m)} />
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: theme.space(1), justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            {clearable && value ? (
              <Button label="Clear" variant="ghost" onPress={() => {
                onChange('');
                setOpen(false);
              }} />
            ) : null}
            <Button label="Cancel" variant="secondary" onPress={() => setOpen(false)} />
            <Button label="Done" icon="check" onPress={() => {
              onChange(`${hour}:${minute}`);
              setOpen(false);
            }} />
          </View>
        </PickerWindow>
      ) : null}
    </>
  );
}
