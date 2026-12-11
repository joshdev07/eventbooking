import { useState } from 'react';
import { View } from 'react-native';
import { Badge, Button, Checkbox, Notice, StatTile, Stepper, TextField } from '@/components/ui';
import { formatDay } from '@/lib/format';
import { useTheme } from '@/theme/ThemeProvider';
import { adminError, useAdmin } from './AdminProvider';
import { DeleteEventSection } from './DeleteEvent';
import { ConfirmButton, formatDateTime, Section } from './parts';
import type { AdminDay, AdminEventSummary } from './types';

/** Live numbers, registration on/off, QR release and the day settings. */
export function OverviewTab({ summary, reload }: { summary: AdminEventSummary; reload: () => Promise<void> }) {
  const { theme } = useTheme();
  const { adminFetch, can } = useAdmin();
  const ev = summary.event;
  const [msg, setMsg] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const canWrite = can('events:write');

  const patch = async (body: Record<string, unknown>, done: string) => {
    setMsg(null);
    try {
      await adminFetch(`/v1/admin/events/${ev.id}`, { method: 'PATCH', body });
      await reload();
      setMsg({ tone: 'ok', text: done });
    } catch (e) {
      setMsg({ tone: 'danger', text: adminError(e) });
    }
  };

  const released = ev.qr_released_at ? new Date(ev.qr_released_at) : null;
  const releasedFuture = released && released.getTime() > Date.now();

  return (
    <View style={{ gap: theme.space(2) }}>
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      {!canWrite ? <Notice tone="info">This API key can view only. Changes need the scope events:write.</Notice> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space(1.5) }}>
        <StatTile tone="primary" label="GUESTS" value={String(summary.guests_total)} sub="on the guest list" />
        <StatTile label="REGISTERED" value={String(summary.guests_registered)} sub="guests with a booking" />
        <StatTile label="NOT YET" value={String(summary.guests_total - summary.guests_registered)} sub="no booking yet" />
      </View>

      <Section
        title="Registration"
        sub={ev.registration_open
          ? 'Open: guests can book, change and cancel.'
          : 'Closed: guests see their booking but cannot book or change.'}
        right={canWrite ? (
          <ConfirmButton
            label={ev.registration_open ? 'Close registration' : 'Open registration'}
            question={ev.registration_open
              ? 'Close registration for all guests now? Existing bookings stay valid.'
              : 'Open registration for all guests now?'}
            confirmLabel={ev.registration_open ? 'Yes, close' : 'Yes, open'}
            variant={ev.registration_open ? 'danger' : 'primary'}
            onConfirm={() => patch({ registration_open: !ev.registration_open }, ev.registration_open ? 'Registration closed.' : 'Registration opened.')}
          />
        ) : null}
      />

      <CompanionsSection max={ev.companions_max} canWrite={canWrite} onSave={(n) => patch({ companions_max: n }, `Companions per guest: ${n}.`)} />

      <Section
        title="QR tickets"
        sub={released
          ? releasedFuture
            ? `Scheduled: guests see their QR code from ${formatDateTime(released.toISOString(), ev.timezone)}.`
            : `Released on ${formatDateTime(released.toISOString(), ev.timezone)}. Registered guests see their QR code.`
          : 'Not released. Guests see their booking without a QR code.'}
        right={canWrite ? (
          released ? (
            <ConfirmButton
              label="Withdraw release"
              question="Hide the QR codes again? Guests then see their booking without a QR code until you release again."
              confirmLabel="Yes, withdraw"
              variant="danger"
              icon="undo"
              onConfirm={() => patch({ qr_released_at: null }, 'QR release withdrawn. Guests no longer see a QR code.')}
            />
          ) : (
            <ConfirmButton
              label="Release QR tickets now"
              question="Release the QR tickets now? Every registered guest then sees their QR code."
              confirmLabel="Yes, release"
              variant="primary"
              icon="ticket"
              onConfirm={() => patch({ qr_released_at: new Date().toISOString() }, 'QR tickets released.')}
            />
          )
        ) : null}
      />

      {summary.days.map((d) => (
        <DayCard key={d.event_day_id} eventId={ev.id} day={d} eventOpen={ev.registration_open} canWrite={canWrite} reload={reload} />
      ))}
      {summary.days.length === 0 ? <Notice tone="warning">This event has no days yet. Add one below so guests can register.</Notice> : null}
      {canWrite ? <AddDay eventId={ev.id} existing={summary.days.map((d) => d.day)} reload={reload} /> : null}
      {canWrite ? <DeleteEventSection summary={summary} /> : null}
    </View>
  );
}

/** Event-wide companion limit (0-3). A value per guest from the import can lower it, never raise it. */
function CompanionsSection({ max, canWrite, onSave }: { max: number; canWrite: boolean; onSave: (n: number) => Promise<void> }) {
  const [value, setValue] = useState(max);
  const [busy, setBusy] = useState(false);
  return (
    <Section
      title="Companions per guest"
      sub={`Each guest can bring up to ${max} companion(s). A "Companions" column in the import can set a lower number per guest.`}
    >
      {canWrite ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 16 }}>
          <View style={{ minWidth: 280, flex: 1 }}>
            <Stepper label="Companions" value={value} min={0} max={3} onChange={setValue} />
          </View>
          <Button
            label="Save"
            icon="check"
            disabled={value === max}
            busy={busy}
            onPress={async () => {
              setBusy(true);
              await onSave(value);
              setBusy(false);
            }}
          />
        </View>
      ) : null}
    </Section>
  );
}

function DayCard({ eventId, day, eventOpen, canWrite, reload }: {
  eventId: string; day: AdminDay; eventOpen: boolean; canWrite: boolean; reload: () => Promise<void>;
}) {
  const { theme } = useTheme();
  const { adminFetch } = useAdmin();
  const [editing, setEditing] = useState(false);
  const [capacity, setCapacity] = useState(String(day.capacity));
  const [label, setLabel] = useState(day.label ?? '');
  const [closed, setClosed] = useState(day.registration_closed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pct = day.capacity > 0 ? Math.min(100, Math.round((day.registered_headcount / day.capacity) * 100)) : 0;
  const cap = Number(capacity);
  const capInvalid = !/^\d{1,5}$/.test(capacity);

  const save = async () => {
    if (capInvalid) return;
    setBusy(true);
    setError(null);
    try {
      await adminFetch(`/v1/admin/events/${eventId}/days/${day.day}`, {
        method: 'PUT',
        body: { capacity: cap, label: label.trim() || null, registration_closed: closed, doors_open: day.doors_open, doors_close: day.doors_close },
      });
      await reload();
      setEditing(false);
    } catch (e) {
      setError(adminError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title={`${day.label ? `${day.label} · ` : ''}${formatDay(day.day, 'en')}`}
      sub={day.doors_open && day.doors_close ? `Doors ${day.doors_open}–${day.doors_close}` : undefined}
      right={<Badge tone={!eventOpen || day.registration_closed ? 'warning' : day.free > 0 ? 'ok' : 'danger'}>
        {!eventOpen ? 'Closed (registration closed)' : day.registration_closed ? 'Booking closed' : day.free > 0 ? 'Booking open' : 'Full'}
      </Badge>}
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space(1.5) }}>
        <StatTile tone="primary" label="BOOKED PLACES" value={String(day.registered_headcount)} sub={`/ ${day.capacity} · ${pct}%`} />
        <StatTile label="FREE" value={String(day.free)} />
        <StatTile label="BOOKINGS" value={String(day.registrations)} sub="guests (places include companions)" />
        <StatTile tone="ok" label="CHECKED IN" value={String(day.checked_in_headcount)} />
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: theme.colors.primarySoft, overflow: 'hidden' }}>
        <View style={{ width: `${pct}%`, height: 8, backgroundColor: theme.colors.primary }} />
      </View>
      {canWrite && !editing ? <Button label="Change day settings" variant="secondary" icon="settings" onPress={() => setEditing(true)} /> : null}
      {editing ? (
        <View style={{ gap: theme.space(1.5) }}>
          <TextField label="Places (capacity)" value={capacity} onChangeText={(v) => setCapacity(v.replace(/\D/g, ''))} keyboardType="number-pad"
            error={capInvalid ? 'Enter a number.' : null} />
          {!capInvalid && cap < day.registered_headcount ? (
            <Notice tone="warning">
              {`${day.registered_headcount} places are already booked. Existing bookings stay valid, but no new bookings are possible and the door will stop at ${cap}.`}
            </Notice>
          ) : null}
          <TextField label="Label (optional)" value={label} onChangeText={setLabel} placeholder="e.g. Day 1" />
          <Checkbox label="Close booking for this day only" checked={closed} onChange={setClosed} />
          {error ? <Notice tone="danger">{error}</Notice> : null}
          <View style={{ flexDirection: 'row', gap: theme.space(1), flexWrap: 'wrap' }}>
            <Button label="Save" icon="check" onPress={() => void save()} busy={busy} disabled={capInvalid} />
            <Button label="Cancel" variant="secondary" onPress={() => {
              setEditing(false);
              setCapacity(String(day.capacity));
              setLabel(day.label ?? '');
              setClosed(day.registration_closed);
              setError(null);
            }} />
          </View>
        </View>
      ) : null}
    </Section>
  );
}

function AddDay({ eventId, existing, reload }: { eventId: string; existing: string[]; reload: () => Promise<void> }) {
  const { theme } = useTheme();
  const { adminFetch } = useAdmin();
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState('');
  const [capacity, setCapacity] = useState('200');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(`${day}T12:00:00Z`))
    && new Date(`${day}T12:00:00Z`).toISOString().startsWith(day);
  const duplicate = existing.includes(day);
  const capOk = /^\d{1,5}$/.test(capacity);

  const add = async () => {
    if (!dateOk || duplicate || !capOk) return;
    setBusy(true);
    setError(null);
    try {
      await adminFetch(`/v1/admin/events/${eventId}/days/${day}`, {
        method: 'PUT',
        body: { capacity: Number(capacity), label: label.trim() || null, registration_closed: false },
      });
      await reload();
      setOpen(false);
      setDay('');
      setLabel('');
    } catch (e) {
      setError(adminError(e));
    } finally {
      setBusy(false);
    }
  };

  if (!open) return <Button label="Add a day" variant="secondary" icon="plus" onPress={() => setOpen(true)} />;
  return (
    <Section title="Add a day">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space(1.5) }}>
        <View style={{ flex: 1, minWidth: 160 }}>
          <TextField label="Date" value={day} onChangeText={(v) => setDay(v.trim())} placeholder="2027-02-26"
            error={day && !dateOk ? 'Enter the date as YYYY-MM-DD.' : duplicate ? 'This day already exists.' : null} />
        </View>
        <View style={{ flex: 1, minWidth: 120 }}>
          <TextField label="Places" value={capacity} onChangeText={(v) => setCapacity(v.replace(/\D/g, ''))} keyboardType="number-pad"
            error={!capOk ? 'Enter a number.' : null} />
        </View>
        <View style={{ flex: 1, minWidth: 140 }}>
          <TextField label="Label (optional)" value={label} onChangeText={setLabel} placeholder={`Day ${existing.length + 1}`} />
        </View>
      </View>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <View style={{ flexDirection: 'row', gap: theme.space(1), flexWrap: 'wrap' }}>
        <Button label="Add day" icon="check" onPress={() => void add()} busy={busy} disabled={!dateOk || duplicate || !capOk} />
        <Button label="Cancel" variant="secondary" onPress={() => setOpen(false)} />
      </View>
    </Section>
  );
}
