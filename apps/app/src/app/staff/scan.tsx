import { useCallback, useEffect, useRef, useState } from 'react';
import { Vibration, View } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { ApiRequestError } from '@/api/client';
import { Button, ErrorText, LinkButton, Screen, Text } from '@/components/ui';
import { useI18n } from '@/i18n/I18nProvider';
import { Scanner } from '@/features/staff/Scanner';
import { ScanResultView } from '@/features/staff/ScanResultView';
import { useStaff } from '@/features/staff/StaffProvider';
import type { ScanResponse } from '@/features/staff/types';
import { UndoLast } from '@/features/staff/UndoLast';

const RESULT_MS = 2000; // briefing 3.2: back to scanning after 2 seconds
const SAME_CODE_PAUSE_MS = 4000; // the same QR still in front of the camera is not scanned again

export default function ScanScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const { session, dayId, staffFetch, setLastCheckin } = useStaff();
  const [result, setResult] = useState<ScanResponse | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const last = useRef<{ data: string; at: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const dismiss = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setResult(null);
  }, []);

  const onScan = useCallback(
    async (data: string) => {
      const now = Date.now();
      if (busy.current || result) return;
      if (last.current && last.current.data === data && now - last.current.at < SAME_CODE_PAUSE_MS) return;
      busy.current = true;
      last.current = { data, at: now };
      setChecking(true);
      setError(null);
      try {
        const r = await staffFetch<ScanResponse>('/v1/staff/scan', { method: 'POST', body: { event_day_id: dayId, qr_text: data } });
        if (r.result === 'ok' && r.checkin_id) setLastCheckin({ checkin_id: r.checkin_id, name: r.guest?.name ?? '' });
        Vibration.vibrate(r.color === 'green' ? 120 : [0, 250, 120, 250]);
        setResult(r);
        timer.current = setTimeout(() => setResult(null), RESULT_MS);
      } catch (e) {
        last.current = null; // allow an immediate retry of the same code
        setError(e instanceof ApiRequestError && e.code === 'network_error' ? t('error.network') : t('form.errorGeneric'));
      } finally {
        busy.current = false;
        setChecking(false);
      }
    },
    [dayId, staffFetch, setLastCheckin, result, t],
  );

  if (!session || !dayId) return <Redirect href="/staff" />;

  return (
    <View style={{ flex: 1 }}>
      <Screen showSettings={false}>
        <LinkButton label={`← ${t('staff.back')}`} onPress={() => router.back()} />
        <Text variant="heading">{t('scan.heading')}</Text>
        <Text variant="muted">{t('scan.hint')}</Text>
        <Scanner active={!result && !checking} onScan={onScan} onUseSearch={() => router.replace('/staff/search')} />
        {checking ? <Text accessibilityLiveRegion="polite">{t('scan.checking')}</Text> : null}
        {error ? <ErrorText>{error}</ErrorText> : null}
        <UndoLast />
        <Button label={t('staff.search')} variant="secondary" onPress={() => router.push('/staff/search')} />
      </Screen>
      {result ? <ScanResultView result={result} timeZone={session.event.timezone} onDismiss={dismiss} /> : null}
    </View>
  );
}
