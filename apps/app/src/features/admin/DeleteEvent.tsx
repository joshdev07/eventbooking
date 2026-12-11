import { useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Notice, Text, TextField } from '@/components/ui';
import { formatDayRange } from '@/lib/format';
import { useTheme } from '@/theme/ThemeProvider';
import { adminError, useAdmin } from './AdminProvider';
import { Section } from './parts';
import type { AdminEventSummary } from './types';

/** Same rule as the API: spaces and letter case do not matter, the words and the name do. */
const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * "Delete event" (decision D17): a button at the end of the overview opens a window with a summary
 * of what goes, and the admin must type "confirm delete <event name>" before the button works.
 * The API checks the same text again.
 */
export function DeleteEventSection({ summary }: { summary: AdminEventSummary }) {
  const [open, setOpen] = useState(false);
  return (
    <Section title="Delete event" sub="Removes this event and all its guests, bookings and check-ins for good.">
      <View style={{ alignSelf: 'flex-start' }}>
        <Button label="Delete event…" variant="danger" icon="trash" onPress={() => setOpen(true)} />
      </View>
      {open ? <DeleteEventModal summary={summary} onClose={() => setOpen(false)} /> : null}
    </Section>
  );
}

function DeleteEventModal({ summary, onClose }: { summary: AdminEventSummary; onClose: () => void }) {
  const { theme } = useTheme();
  const { adminFetch } = useAdmin();
  const router = useRouter();
  const ev = summary.event;
  const phrase = `confirm delete ${ev.name}`;
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = norm(typed) === norm(phrase);

  const days = summary.days.map((d) => d.day);
  const registrations = summary.days.reduce((n, d) => n + d.registrations, 0);
  const checkedIn = summary.days.reduce((n, d) => n + d.checked_in_headcount, 0);
  const facts: [string, string][] = [
    ['Event', `${ev.name} (${ev.slug})`],
    ['Dates', days.length ? formatDayRange(days, 'en') : 'no days'],
    ['Guests', `${summary.guests_total} on the guest list, ${summary.guests_registered} with a booking`],
    ['Bookings', `${registrations} (${checkedIn} people already checked in)`],
    ['Door team', `${summary.staff_access.length} PIN${summary.staff_access.length === 1 ? '' : 's'}`],
  ];

  const remove = async () => {
    if (!matches) return;
    setBusy(true);
    setError(null);
    try {
      await adminFetch(`/v1/admin/events/${ev.id}/delete`, { method: 'POST', body: { confirm: typed } });
      onClose();
      router.replace('/admin');
    } catch (e) {
      setError(adminError(e));
      setBusy(false);
    }
  };

  return (
    <Modal transparent animationType="fade" visible onRequestClose={busy ? undefined : onClose}>
      <Pressable
        accessibilityLabel="Close"
        onPress={busy ? undefined : onClose}
        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', alignItems: 'center', padding: theme.space(2) }}
      >
        {/* Inner Pressable stops a click inside the window from closing it. */}
        <Pressable onPress={() => undefined} style={{ width: '100%', maxWidth: 520, maxHeight: '90%' }}>
          <ScrollView
            accessibilityRole="alert"
            style={{ backgroundColor: theme.colors.card, borderRadius: theme.radius.lg }}
            contentContainerStyle={{ padding: theme.space(3), gap: theme.space(2) }}
          >
            <Text variant="title">Delete this event?</Text>
            <Notice tone="danger">
              This deletes the event with all guests, bookings, tickets, check-ins, days, door team PINs and import history.
              It cannot be undone. Download the exports first if you still need the data.
            </Notice>
            <View style={{ gap: theme.space(1) }}>
              {facts.map(([k, v]) => (
                <View key={k} style={{ flexDirection: 'row', gap: theme.space(1.5) }}>
                  <Text style={{ width: 90, color: theme.colors.muted }}>{k}</Text>
                  <Text style={{ flex: 1 }}>{v}</Text>
                </View>
              ))}
            </View>
            <TextField
              label={`To confirm, type: ${phrase}`}
              value={typed}
              onChangeText={setTyped}
              placeholder={phrase}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              editable={!busy}
              onSubmitEditing={() => void remove()}
            />
            {error ? <Notice tone="danger">{error}</Notice> : null}
            <View style={{ flexDirection: 'row', gap: theme.space(1), flexWrap: 'wrap' }}>
              <Button label="Delete event for good" variant="danger" icon="trash" busy={busy} disabled={!matches} onPress={() => void remove()} />
              <Button label="Cancel" variant="secondary" onPress={onClose} disabled={busy} />
            </View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
