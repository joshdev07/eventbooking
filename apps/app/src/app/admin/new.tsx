import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Checkbox, Notice, Stepper, Text, TextField } from '@/components/ui';
import { AdminFrame } from '@/features/admin/AdminFrame';
import { adminError, useAdmin } from '@/features/admin/AdminProvider';
import { Section } from '@/features/admin/parts';
import { formatDay } from '@/lib/format';
import { useTheme } from '@/theme/ThemeProvider';

interface DayDraft {
  key: number;
  day: string;
  capacity: string;
  label: string;
  doors_open: string;
  doors_close: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;

/** "Open House 2027" -> "open-house-2027" */
function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
}

function validDate(d: string): boolean {
  return DATE.test(d) && !Number.isNaN(Date.parse(`${d}T12:00:00Z`)) && new Date(`${d}T12:00:00Z`).toISOString().startsWith(d);
}

/** 30 days after the last event day: the briefing's default deletion date (8.5). */
function retentionAfter(lastDay: string): string {
  const d = new Date(`${lastDay}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 30);
  return d.toISOString().slice(0, 10);
}

/** /admin/new: create an event with its days in one form. Registration starts closed. */
export default function NewEvent() {
  const { theme } = useTheme();
  const router = useRouter();
  const { adminFetch } = useAdmin();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [location, setLocation] = useState('');
  const [privacyUrl, setPrivacyUrl] = useState('');
  const [privacyVersion, setPrivacyVersion] = useState('');
  const [companions, setCompanions] = useState(0);
  const [openNow, setOpenNow] = useState(false);
  const [days, setDays] = useState<DayDraft[]>([{ key: 1, day: '', capacity: '200', label: 'Day 1', doors_open: '', doors_close: '' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  const effSlug = slugTouched ? slug : slugify(name);
  const slugOk = /^[a-z0-9][a-z0-9-]{1,62}$/.test(effSlug);
  const urlOk = !privacyUrl.trim() || /^https:\/\/\S+$/.test(privacyUrl.trim());
  const dayErrors = days.map((d) => {
    if (!validDate(d.day)) return 'Enter the date as YYYY-MM-DD.';
    if (!/^\d{1,5}$/.test(d.capacity)) return 'Enter the number of places.';
    if ((d.doors_open && !TIME.test(d.doors_open)) || (d.doors_close && !TIME.test(d.doors_close))) return 'Times as HH:MM, e.g. 09:00.';
    if (days.filter((x) => x.day === d.day).length > 1) return 'This date is listed twice.';
    return null;
  });
  const valid = name.trim().length > 0 && slugOk && urlOk && dayErrors.every((e) => !e);

  const setDay = (key: number, patch: Partial<DayDraft>) => setDays((ds) => ds.map((d) => (d.key === key ? { ...d, ...patch } : d)));

  const create = async () => {
    setTried(true);
    if (!valid) return;
    setBusy(true);
    setError(null);
    const sorted = [...days].sort((a, b) => a.day.localeCompare(b.day));
    try {
      const ev = await adminFetch<{ id: string }>('/v1/admin/events', {
        method: 'POST',
        body: {
          slug: effSlug,
          name: name.trim(),
          location_text: location.trim() || null,
          privacy_url: privacyUrl.trim() || null,
          privacy_version: privacyVersion.trim() || null,
          companions_max: companions,
          registration_open: openNow,
          retention_delete_after: retentionAfter(sorted[sorted.length - 1]!.day),
        },
      });
      for (const d of sorted) {
        await adminFetch(`/v1/admin/events/${ev.id}/days/${d.day}`, {
          method: 'PUT',
          body: {
            capacity: Number(d.capacity),
            label: d.label.trim() || null,
            registration_closed: false,
            doors_open: d.doors_open || null,
            doors_close: d.doors_close || null,
          },
        });
      }
      router.replace({ pathname: '/admin/[eventId]', params: { eventId: ev.id } });
    } catch (e) {
      setError(adminError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminFrame title="New event" onBack={() => (router.canGoBack() ? router.back() : router.replace('/admin'))}>
      <Section title="Event">
        <TextField label="Name" value={name} onChangeText={setName} placeholder="e.g. Open House 2027" error={tried && !name.trim() ? 'Enter a name.' : null} />
        <TextField
          label="Short name in links (slug)"
          value={effSlug}
          onChangeText={(v) => {
            setSlugTouched(true);
            setSlug(v.toLowerCase().replace(/[^a-z0-9-]/g, ''));
          }}
          autoCapitalize="none"
          hint="Lower-case letters, numbers and hyphens. Used by the team app and the CLI. Cannot be changed later."
          error={(tried || slugTouched) && !slugOk ? 'Use 2–63 characters: a–z, 0–9 and hyphens, starting with a letter or number.' : null}
        />
        <TextField label="Location (optional)" value={location} onChangeText={setLocation} placeholder="e.g. Hamburg" />
        <TextField label="Privacy policy link (optional)" value={privacyUrl} onChangeText={setPrivacyUrl} autoCapitalize="none"
          placeholder="https://…" error={!urlOk ? 'Use a full https:// link.' : null} />
        <TextField label="Privacy policy version (optional)" value={privacyVersion} onChangeText={setPrivacyVersion}
          placeholder="e.g. 2026-12-01" hint="Guests agree to exactly this version when they register." />
        <Stepper label="Companions per guest" value={companions} min={0} max={3} onChange={setCompanions}
          hint="How many extra people a guest may bring (counted in the places)." />
        <Checkbox label="Open registration right away" checked={openNow} onChange={setOpenNow} />
        {!openNow ? <Text variant="muted">Registration stays closed until you open it on the event page.</Text> : null}
      </Section>

      <Section title="Days" sub="Each day has its own number of places.">
        {days.map((d, i) => (
          <View key={d.key} style={{ gap: theme.space(1), paddingBottom: theme.space(1.5), borderBottomWidth: 1, borderColor: theme.colors.line }}>
            <Text variant="label">{validDate(d.day) ? formatDay(d.day, 'en') : `Day ${i + 1}`}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space(1.5) }}>
              <View style={{ flex: 1, minWidth: 160 }}>
                <TextField label="Date" value={d.day} onChangeText={(v) => setDay(d.key, { day: v.trim() })} placeholder="2027-02-24" />
              </View>
              <View style={{ flex: 1, minWidth: 120 }}>
                <TextField label="Places" value={d.capacity} onChangeText={(v) => setDay(d.key, { capacity: v.replace(/\D/g, '') })} keyboardType="number-pad" />
              </View>
              <View style={{ flex: 1, minWidth: 140 }}>
                <TextField label="Label (optional)" value={d.label} onChangeText={(v) => setDay(d.key, { label: v })} />
              </View>
              <View style={{ flex: 1, minWidth: 110 }}>
                <TextField label="Doors open" value={d.doors_open} onChangeText={(v) => setDay(d.key, { doors_open: v.trim() })} placeholder="09:00" />
              </View>
              <View style={{ flex: 1, minWidth: 110 }}>
                <TextField label="Doors close" value={d.doors_close} onChangeText={(v) => setDay(d.key, { doors_close: v.trim() })} placeholder="17:00" />
              </View>
            </View>
            {tried && dayErrors[i] ? <Notice tone="danger">{dayErrors[i]!}</Notice> : null}
            {days.length > 1 ? (
              <Button label="Remove this day" variant="ghost" icon="x" onPress={() => setDays((ds) => ds.filter((x) => x.key !== d.key))} />
            ) : null}
          </View>
        ))}
        <Button
          label="Add another day"
          variant="secondary"
          icon="plus"
          onPress={() => setDays((ds) => [...ds, { key: Date.now(), day: '', capacity: ds[ds.length - 1]?.capacity ?? '200', label: `Day ${ds.length + 1}`, doors_open: '', doors_close: '' }])}
        />
      </Section>

      {error ? <Notice tone="danger">{error}</Notice> : null}
      {tried && !valid ? <Notice tone="warning">Please check the fields marked above.</Notice> : null}
      <Button label="Create event" icon="check" onPress={() => void create()} busy={busy} />
      <Text variant="muted">Colours and logo (theme) are set by the technical team. Guests are added on the event page under “Import guests”.</Text>
    </AdminFrame>
  );
}
