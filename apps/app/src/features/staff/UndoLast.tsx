import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, ErrorText, Text } from '@/components/ui';
import { useI18n } from '@/i18n/I18nProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { useStaff } from './StaffProvider';

/**
 * "Undo last check-in" with one tap plus confirmation (briefing 3.2). Undo keeps an audit
 * entry on the server; the check-in is marked undone, never deleted.
 */
export function UndoCheckin({
  checkinId,
  name,
  label,
  onDone,
}: {
  checkinId: string;
  name: string;
  label?: string;
  onDone?: () => void;
}) {
  const { t } = useI18n();
  const { theme } = useTheme();
  const { staffFetch, lastCheckin, setLastCheckin } = useStaff();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const undo = async () => {
    setBusy(true);
    setError(null);
    try {
      await staffFetch(`/v1/staff/checkins/${checkinId}/undo`, { method: 'POST', body: { reason: 'undo at door' } });
      if (lastCheckin?.checkin_id === checkinId) setLastCheckin(null);
      setAsking(false);
      onDone?.();
    } catch {
      setError(t('form.errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  if (!asking) {
    return <Button label={label ?? t('staff.undoLast', { name })} variant="secondary" onPress={() => setAsking(true)} />;
  }
  return (
    <Card>
      <Text role="alert">{t('staff.undoAsk', { name })}</Text>
      <View style={{ gap: theme.space(1) }}>
        <Button label={t('staff.undoYes')} variant="danger" onPress={undo} busy={busy} />
        <Button label={t('staff.undoNo')} variant="secondary" onPress={() => setAsking(false)} />
      </View>
      {error ? <ErrorText>{error}</ErrorText> : null}
    </Card>
  );
}

export function UndoLast({ onDone }: { onDone?: () => void }) {
  const { lastCheckin } = useStaff();
  if (!lastCheckin) return null;
  return <UndoCheckin key={lastCheckin.checkin_id} checkinId={lastCheckin.checkin_id} name={lastCheckin.name} onDone={onDone} />;
}
