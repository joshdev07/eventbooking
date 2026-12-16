import { useState } from 'react';
import { View } from 'react-native';
import { Badge, Button, Notice, Text, TextField } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { adminError, useAdmin } from './AdminProvider';
import { ConfirmButton, copyText, formatDateTime, randomPin, Section, useToast } from './parts';
import type { AdminEventSummary } from './types';

/** Door team PIN: create or change it. Changing it signs out every door device using it. */
export function TeamTab({ summary, reload }: { summary: AdminEventSummary; reload: () => Promise<void> }) {
  const { theme } = useTheme();
  const { toast, show } = useToast();
  const { adminFetch, can } = useAdmin();
  const ev = summary.event;
  const existing = summary.staff_access;
  const [label, setLabel] = useState(existing[0]?.label ?? 'door team');
  const [pin, setPin] = useState('');
  const [saved, setSaved] = useState<{ label: string; pin: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pinValid = /^\d{6,8}$/.test(pin);
  const rotating = existing.some((a) => a.label === label.trim());

  const save = async () => {
    setError(null);
    try {
      await adminFetch(`/v1/admin/events/${ev.id}/staff-access`, { method: 'POST', body: { label: label.trim(), pin } });
      setSaved({ label: label.trim(), pin });
      setPin('');
      await reload();
    } catch (e) {
      setError(adminError(e));
    }
  };

  return (
    <View style={{ gap: theme.space(2) }}>
      {toast}
      <Section title="Door access" sub="The door team signs in to the team area with this PIN (6 to 8 digits).">
        {existing.length === 0 ? <Notice tone="warning">No PIN yet: the door team cannot sign in.</Notice> : null}
        {existing.map((a) => (
          <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(1), flexWrap: 'wrap' }}>
            <Text variant="label">{a.label}</Text>
            <Badge tone={a.active ? 'ok' : 'neutral'}>{a.active ? 'Active' : 'Inactive'}</Badge>
            {a.locked_until ? (
              <Badge tone="danger">{`Locked after wrong PINs until ${formatDateTime(a.locked_until, ev.timezone)}`}</Badge>
            ) : null}
            <Text variant="muted">{`since ${formatDateTime(a.created_at, ev.timezone)}`}</Text>
          </View>
        ))}
      </Section>

      {saved ? (
        <Section title="PIN saved" sub="Shown only now. Store it in the password manager and give it to the door team in person.">
          <Text variant="title" style={{ letterSpacing: 4 }}>{saved.pin}</Text>
          <View style={{ flexDirection: 'row', gap: theme.space(1), flexWrap: 'wrap' }}>
            <Button label="Copy PIN" variant="secondary" icon="key" onPress={() => void copyText(saved.pin).then((ok) => show(ok ? 'PIN copied' : 'Could not copy the PIN', ok ? 'ok' : 'danger'))} />
            <Button label="Done, hide it" variant="ghost" onPress={() => setSaved(null)} />
          </View>
        </Section>
      ) : null}

      {can('events:write') ? (
        <Section title={existing.length ? 'Change the PIN' : 'Create the PIN'}>
          <TextField label="Name of the access" value={label} onChangeText={setLabel} hint="Usually one shared PIN, e.g. door team." />
          <TextField
            label="New PIN"
            value={pin}
            onChangeText={(v) => setPin(v.replace(/\D/g, '').slice(0, 8))}
            keyboardType="number-pad"
            autoComplete="off"
            error={pin && !pinValid ? 'Use 6 to 8 digits.' : null}
          />
          <View style={{ flexDirection: 'row', gap: theme.space(1), flexWrap: 'wrap' }}>
            <Button label="Generate a random PIN" variant="ghost" icon="key" onPress={() => setPin(randomPin())} />
          </View>
          {error ? <Notice tone="danger">{error}</Notice> : null}
          <ConfirmButton
            label={rotating ? 'Change PIN' : 'Create PIN'}
            question={rotating
              ? `Change the PIN for "${label.trim()}"? All door devices signed in with the old PIN are signed out and need the new PIN.`
              : `Create the PIN for "${label.trim()}"?`}
            confirmLabel={rotating ? 'Yes, change' : 'Yes, create'}
            variant={rotating ? 'danger' : 'primary'}
            disabled={!pinValid || !label.trim()}
            onConfirm={save}
          />
        </Section>
      ) : (
        <Notice tone="info">This API key cannot change the PIN (scope events:write).</Notice>
      )}
    </View>
  );
}
