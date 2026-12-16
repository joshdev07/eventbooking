/** Small building blocks for the admin portal (desktop web). */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Pressable, ScrollView, View } from 'react-native';
import { Button, Card, Text } from '@/components/ui';
import { Icon, type IconName } from '@/components/Icon';
import { useTheme } from '@/theme/ThemeProvider';

/** Tab strip; plain buttons with aria-selected so it reads as tabs. */
/** Section tabs: one row with an underline under the current tab; swipe sideways when they do not fit. */
export function Tabs<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const { theme } = useTheme();
  return (
    <View style={{ borderBottomWidth: 1, borderBottomColor: theme.colors.line }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: theme.space(0.5) }}>
        <View role="tablist" style={{ flexDirection: 'row', gap: theme.space(0.5) }}>
          {options.map((o) => {
            const on = o.value === value;
            return (
              <Pressable
                key={o.value}
                role="tab"
                aria-selected={on}
                accessibilityLabel={o.label}
                onPress={() => onChange(o.value)}
                style={{
                  minHeight: 44,
                  paddingHorizontal: theme.space(1.5),
                  justifyContent: 'center',
                  borderBottomWidth: 3,
                  borderBottomColor: on ? theme.colors.primary : 'transparent',
                  marginBottom: -1,
                }}
              >
                <Text variant="label" style={{ color: on ? theme.colors.primary : theme.colors.muted }}>{o.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

/** Compact single choice as a row of chips (radio group), for filters. */
export function Chips<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.space(0.75) }}>
      <Text variant="label" style={{ fontSize: theme.font.small }}>{label}</Text>
      <View role="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space(0.75) }}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable
              key={o.value}
              role="radio"
              aria-checked={on}
              accessibilityLabel={o.label}
              onPress={() => onChange(o.value)}
              style={{
                minHeight: 40,
                paddingHorizontal: theme.space(1.5),
                justifyContent: 'center',
                borderRadius: 999,
                borderWidth: 1.5,
                borderColor: on ? theme.colors.primary : theme.colors.line,
                backgroundColor: on ? theme.colors.primary : theme.colors.card,
              }}
            >
              <Text variant="label" style={{ fontSize: theme.font.small, color: on ? theme.colors.onPrimary : theme.colors.text }}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** A titled card section. */
export function Section({ title, sub, children, right }: { title: string; sub?: string; children?: ReactNode; right?: ReactNode }) {
  const { theme } = useTheme();
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: theme.space(2), flexWrap: 'wrap' }}>
        <View style={{ flex: 1, minWidth: 240, gap: 2 }}>
          <Text variant="title">{title}</Text>
          {sub ? <Text variant="muted">{sub}</Text> : null}
        </View>
        {right}
      </View>
      {children}
    </Card>
  );
}

/**
 * Button that asks before it acts: the first press shows the question with Yes / Cancel.
 * Used for everything that changes what guests or the door team see.
 */
export function ConfirmButton({
  label,
  question,
  confirmLabel,
  onConfirm,
  variant = 'secondary',
  icon,
  disabled,
}: {
  label: string;
  question: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
  variant?: 'primary' | 'secondary' | 'danger';
  icon?: IconName;
  disabled?: boolean;
}) {
  const { theme } = useTheme();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!asking) return <Button label={label} icon={icon} variant={variant} disabled={disabled} onPress={() => setAsking(true)} />;
  return (
    <View style={{ gap: theme.space(1), padding: theme.space(1.5), borderRadius: theme.radius.md, backgroundColor: theme.colors.background }}>
      <Text role="alert">{question}</Text>
      <View style={{ flexDirection: 'row', gap: theme.space(1), flexWrap: 'wrap' }}>
        <Button
          label={confirmLabel}
          variant={variant === 'secondary' ? 'primary' : variant}
          busy={busy}
          onPress={async () => {
            setBusy(true);
            try {
              await onConfirm();
            } finally {
              setBusy(false);
              setAsking(false);
            }
          }}
        />
        <Button label="Cancel" variant="secondary" onPress={() => setAsking(false)} disabled={busy} />
      </View>
    </View>
  );
}

/** Simple table row for desktop lists. */
export function TableRow({ cells, header = false, widths }: { cells: ReactNode[]; header?: boolean; widths: number[] }) {
  const { theme } = useTheme();
  return (
    <View
      role="row"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.space(1),
        paddingVertical: theme.space(1),
        borderBottomWidth: 1,
        borderColor: theme.colors.line,
      }}
    >
      {cells.map((c, i) => (
        <View key={i} role={header ? 'columnheader' : 'cell'} style={{ flex: widths[i] ?? 1, minWidth: 0 }}>
          {typeof c === 'string' || typeof c === 'number' ? (
            <Text variant={header ? 'label' : 'body'} numberOfLines={2} style={header ? { fontSize: theme.font.small, color: theme.colors.muted } : undefined}>
              {String(c)}
            </Text>
          ) : (
            c
          )}
        </View>
      ))}
    </View>
  );
}

/** Opens the browser's file picker and resolves with the chosen file's text (web only). */
export function pickTextFile(accept = '.csv,text/csv'): Promise<{ name: string; text: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      file.text().then((text) => resolve({ name: file.name, text }), () => resolve(null));
    };
    input.click();
  });
}

/** Random 8-digit PIN from the browser's secure random source. */
export function randomPin(): string {
  const n = new Uint32Array(1);
  crypto.getRandomValues(n);
  return String(n[0]! % 100_000_000).padStart(8, '0');
}

/**
 * Copies text to the clipboard. Accepts the text or a promise of it: browsers only allow writing to
 * the clipboard during the click, so text still loading from the server is handed over as a promise
 * (ClipboardItem) instead of awaiting it first. Falls back to the older copy command.
 */
export async function copyText(text: string | Promise<string>): Promise<boolean> {
  const clip = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
  if (typeof text !== 'string' && clip?.write && typeof ClipboardItem !== 'undefined') {
    try {
      await clip.write([new ClipboardItem({ 'text/plain': text.then((t) => new Blob([t], { type: 'text/plain' })) })]);
      return true;
    } catch {
      // fall through: some browsers do not take a promise here
    }
  }
  const value = await text;
  try {
    if (!clip) throw new Error('no clipboard');
    await clip.writeText(value);
    return true;
  } catch {
    return legacyCopy(value);
  }
}

function legacyCopy(value: string): boolean {
  if (typeof document === 'undefined') return false;
  const area = document.createElement('textarea');
  area.value = value;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  let ok: boolean;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

/** Short message at the bottom of the window ("Link copied"), gone after a few seconds. */
export function Toast({ message, tone = 'ok' }: { message: string | null; tone?: 'ok' | 'danger' }) {
  const { theme } = useTheme();
  if (!message) return null;
  const box = (
    <View
      pointerEvents="none"
      style={{ position: 'fixed' as 'absolute', left: 0, right: 0, bottom: theme.space(3), alignItems: 'center', zIndex: 1000, paddingHorizontal: theme.space(2) }}
    >
      <View
        role="status"
        aria-live="polite"
        style={[{
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.space(1),
          maxWidth: 480,
          paddingVertical: theme.space(1.25),
          paddingHorizontal: theme.space(2),
          borderRadius: theme.radius.md,
          backgroundColor: tone === 'ok' ? '#111827' : theme.colors.danger,
        }, theme.shadow]}
      >
        <Icon name={tone === 'ok' ? 'check' : 'x'} size={18} color="#FFFFFF" />
        <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>{message}</Text>
      </View>
    </View>
  );
  // Attached to the page itself, so it sits at the bottom of the window, not inside the scrolled list.
  return typeof document !== 'undefined' ? createPortal(box, document.body) : box;
}

/** Toast state: show(message) replaces the current one and hides it after `ms`. */
export function useToast(ms = 2600) {
  const [toast, setToast] = useState<{ message: string; tone: 'ok' | 'danger' } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((message: string, tone: 'ok' | 'danger' = 'ok') => {
    if (timer.current) clearTimeout(timer.current);
    setToast({ message, tone });
    timer.current = setTimeout(() => setToast(null), ms);
  }, [ms]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return { toast: <Toast message={toast?.message ?? null} tone={toast?.tone} />, show };
}

/** "24.02.2027, 09:30" in the event's timezone. */
export function formatDateTime(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('de-DE', { timeZone, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/** React Native Web's system font stack; plain DOM elements do not inherit it. */
const WEB_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

/**
 * Dropdown for one column of an uploaded file (web only, like the whole portal): the browser's own
 * <select>, so keyboard and screen readers work and long column lists stay compact.
 */
export function ColumnSelect({ label, value, options, onChange, required = false, example }: {
  label: string;
  value: number | null;
  options: string[];
  onChange: (v: number | null) => void;
  required?: boolean;
  example?: string;
}) {
  const { theme } = useTheme();
  const id = `col-${label.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: theme.space(1.5) }}>
      <View style={{ width: 180 }}>
        <label htmlFor={id} style={{ fontFamily: WEB_FONT, fontWeight: 700, color: theme.colors.text, fontSize: theme.font.body }}>
          {label}{required ? ' *' : ''}
        </label>
      </View>
      <select
        id={id}
        value={value === null ? '' : String(value)}
        aria-required={required}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        style={{
          minHeight: 44, minWidth: 260, padding: '0 12px', borderRadius: 12, fontSize: theme.font.body, fontFamily: WEB_FONT,
          border: `1.5px solid ${value === null && required ? theme.colors.danger : theme.colors.line}`,
          backgroundColor: theme.colors.card, color: theme.colors.text,
        }}
      >
        <option value="">{required ? '— choose a column —' : '— not in the file —'}</option>
        {options.map((h, i) => (
          <option key={i} value={String(i)}>{h || `Column ${i + 1}`}</option>
        ))}
      </select>
      <Text variant="muted" numberOfLines={1} style={{ flex: 1, minWidth: 160 }}>{example ? `e.g. ${example}` : ''}</Text>
    </View>
  );
}
