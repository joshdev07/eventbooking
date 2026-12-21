import { useMemo, useState, type ReactNode } from 'react';
import { Linking, View } from 'react-native';
import { ApiRequestError, apiFetch } from '@/api/client';
import type { InviteDto, RegistrationDto } from '@/api/types';
import {
  Button,
  Card,
  Checkbox,
  DateTiles,
  ErrorText,
  LinkButton,
  Screen,
  Stepper,
  Text,
  TextField,
  type DateTileOption,
} from '@/components/ui';
import { PROFILE_FIELDS, type ProfileFieldKey } from '@/config/profileFields';
import { useI18n } from '@/i18n/I18nProvider';
import { dayParts, formatDay, formatDayLabel } from '@/lib/format';
import { useTheme } from '@/theme/ThemeProvider';

interface Props {
  token: string;
  invite: InviteDto;
  /** Rendered above the form (event header, notices). */
  header: ReactNode;
  /** Rendered below the form (app hint). */
  after?: ReactNode;
  onSaved: (reg: RegistrationDto) => void;
  /** The server says the data is outdated (day full, privacy text changed): reload availability. */
  onStale: () => void;
  onCancelEdit?: () => void;
}

/** "Almost full" below this share of free places (ticketing-app style scarcity hint, truthful). */
const ALMOST_FULL = 0.15;

/**
 * Registration as a booking flow: pick the day on date tiles, number of people, your details,
 * consent; a sticky bar at the bottom shows the summary and the confirm button.
 */
export function RegistrationForm({ token, invite, header, after, onSaved, onStale, onCancelEdit }: Props) {
  const { t, locale } = useI18n();
  const { theme } = useTheme();
  const editing = !!invite.registration;

  const [profile, setProfile] = useState<Record<ProfileFieldKey, string>>(() => ({
    first_name: invite.guest.first_name ?? '',
    last_name: invite.guest.last_name ?? '',
    company: invite.guest.company ?? '',
    job_title: invite.guest.job_title ?? '',
  }));

  const initialDay = useMemo(() => {
    if (invite.registration) return invite.registration.event_day_id;
    const preferred = invite.days.find((d) => d.day === invite.guest.preferred_day && d.open);
    if (preferred) return preferred.event_day_id;
    const open = invite.days.filter((d) => d.open);
    return open.length === 1 ? open[0]!.event_day_id : null;
  }, [invite]);

  const [dayId, setDayId] = useState<string | null>(initialDay);
  const [companions, setCompanions] = useState(Math.max(0, (invite.registration?.party_size ?? 1) - 1));
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<{ day?: string; full?: boolean; consent?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);

  const tiles: DateTileOption[] = invite.days.map((d) => {
    const own = d.event_day_id === invite.registration?.event_day_id;
    const bookable = d.open || own;
    const almost = bookable && d.capacity > 0 && d.free / d.capacity <= ALMOST_FULL;
    const status = !bookable ? t('form.fullShort') : almost ? t('form.almostFull') : t('form.freeShort', { free: d.free });
    const parts = dayParts(d.day, locale);
    return {
      value: d.event_day_id,
      ...parts,
      status,
      tone: !bookable ? 'danger' : almost ? 'warning' : 'ok',
      disabled: !bookable,
      a11yLabel: `${d.label ? `${formatDayLabel(d.label, locale)}, ` : ''}${formatDay(d.day, locale)}, ${bookable ? d.free === 1 ? t('form.dayFreeOne') : t('form.dayFree', { free: d.free }) : t('form.dayFull')}`,
    };
  });
  const chosen = invite.days.find((d) => d.event_day_id === dayId);
  const shortDay = (day: string) => {
    const p = dayParts(day, locale);
    return locale === 'de' ? `${p.dayNumber}. ${p.month}` : `${p.dayNumber} ${p.month}`;
  };
  const people = 1 + companions;
  // Places this guest can still take on the chosen day (their own current booking counts as free).
  const own = chosen && chosen.event_day_id === invite.registration?.event_day_id ? invite.registration.party_size : 0;
  const room = (chosen?.free ?? 0) + own;
  const fullError = room > 0 && room < people ? (room === 1 ? t('form.errorRoomOne') : t('form.errorRoom', { free: room })) : t('form.errorDayFull');
  const clearDayError = () => setErrors((e) => ({ ...e, day: undefined, full: false }));

  const submit = async () => {
    const next: typeof errors = {};
    if (!dayId) next.day = t('form.errorDay');
    if (!consent) next.consent = t('form.errorConsent');
    setErrors(next);
    if (next.day || next.consent) return;

    setBusy(true);
    try {
      const reg = await apiFetch<RegistrationDto>(`/v1/public/invites/${token}/registration`, {
        method: 'PUT',
        body: {
          event_day_id: dayId,
          party_size: people,
          profile: Object.fromEntries(PROFILE_FIELDS.map((f) => [f.key, profile[f.key].trim() || null])),
          consent: { accepted: true, privacy_version: invite.event.privacy_version ?? '' },
          locale,
        },
      });
      onSaved(reg);
    } catch (e) {
      if (e instanceof ApiRequestError) {
        if (e.code === 'day_full') {
          // The text follows from the reloaded places: no place left, or fewer than this group needs.
          setErrors({ full: true });
          onStale();
        } else if (e.code === 'registration_closed') {
          setErrors({ form: t('form.errorClosed') });
          onStale();
        } else if (e.code === 'consent_required') {
          setConsent(false);
          setErrors({ consent: t('form.errorConsent') });
          onStale();
        } else if (e.code === 'network_error') {
          setErrors({ form: t('error.network') });
        } else {
          setErrors({ form: t('form.errorGeneric') });
        }
      } else {
        setErrors({ form: t('form.errorGeneric') });
      }
    } finally {
      setBusy(false);
    }
  };

  const footer = (
    <>
      <View style={{ flex: 1 }}>
        <Text variant="label" numberOfLines={1}>
          {chosen ? t('form.summary', { day: shortDay(chosen.day), count: people }) : t('form.summaryNone')}
        </Text>
        {errors.form ? <ErrorText>{errors.form}</ErrorText> : chosen?.label ? <Text variant="muted">{formatDayLabel(chosen.label, locale)}</Text> : null}
      </View>
      <Button label={editing ? t('form.save') : t('form.submit')} onPress={submit} busy={busy} />
    </>
  );

  return (
    <Screen footer={footer}>
      {header}
      <Card>
        <Text variant="title">{t('form.whenHeading')}</Text>
        <DateTiles label={t('form.day')} value={dayId} options={tiles} onChange={(v) => { setDayId(v); clearDayError(); }} error={errors.full ? fullError : errors.day} />
        {invite.event.companions_max > 0 ? (
          <Stepper
            label={t('form.companions')}
            value={companions}
            min={0}
            max={invite.event.companions_max}
            onChange={(v) => { setCompanions(v); clearDayError(); }}
            hint={t('form.companionsHint', { max: invite.event.companions_max })}
          />
        ) : null}
      </Card>

      <Card>
        <Text variant="title">{t('form.detailsHeading')}</Text>
        <View style={{ gap: theme.space(1.5) }}>
          {PROFILE_FIELDS.map((f) => (
            <TextField
              key={f.key}
              label={t(f.label)}
              value={profile[f.key]}
              onChangeText={(v) => setProfile((p) => ({ ...p, [f.key]: v }))}
              autoComplete={f.autoComplete}
              maxLength={f.maxLength}
            />
          ))}
          <TextField label={t('form.email')} value={invite.guest.email} editable={false} hint={t('form.emailHint')} />
        </View>
      </Card>

      <Card>
        <Text variant="title">{t('form.consentHeading')}</Text>
        <Checkbox label={t('form.consent')} checked={consent} onChange={setConsent} error={errors.consent} />
        {invite.event.privacy_url ? (
          <LinkButton label={t('form.privacyLink')} onPress={() => void Linking.openURL(invite.event.privacy_url!)} />
        ) : null}
      </Card>

      {onCancelEdit ? <Button label={t('form.cancelEdit')} variant="ghost" onPress={onCancelEdit} /> : null}
      {after}
    </Screen>
  );
}
