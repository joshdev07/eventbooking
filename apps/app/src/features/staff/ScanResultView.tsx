import { Pressable, View } from 'react-native';
import { useI18n } from '@/i18n/I18nProvider';
import { formatDay } from '@/lib/format';
import { Text } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import type { ScanResponse } from './types';

/**
 * Full-screen result (briefing 3.2, 4.10): green or red, and always in words too
 * ("ADMITTED" / "DENIED" plus the reason), so it never depends on colour alone.
 * Tap anywhere to continue early.
 */
export function ScanResultView({ result, timeZone, onDismiss }: { result: ScanResponse; timeZone: string; onDismiss: () => void }) {
  const { t, locale } = useI18n();
  const { theme } = useTheme();
  const ok = result.color === 'green';
  const time = result.first_checkin_at
    ? new Intl.DateTimeFormat(locale === 'de' ? 'de-DE' : 'en-GB', { timeZone, hour: '2-digit', minute: '2-digit' }).format(new Date(result.first_checkin_at))
    : '';
  const reason = t(`scan.reason.${result.result}`, {
    time,
    day: result.valid_day ? formatDay(result.valid_day, locale) : '',
  });

  return (
    <Pressable
      onPress={onDismiss}
      accessibilityRole="alert"
      accessibilityLabel={`${ok ? t('scan.admitted') : t('scan.denied')}. ${reason}. ${result.guest?.name ?? ''}`}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: ok ? theme.colors.ok : theme.colors.danger,
        alignItems: 'center',
        justifyContent: 'center',
        padding: theme.space(3),
        gap: theme.space(2),
        zIndex: 10,
      }}
    >
      <Text style={{ color: '#FFFFFF', fontSize: 48, fontWeight: '800', textAlign: 'center' }}>{ok ? '✓' : '✕'}</Text>
      <Text style={{ color: '#FFFFFF', fontSize: 40, fontWeight: '800', textAlign: 'center' }}>
        {ok ? t('scan.admitted') : t('scan.denied')}
      </Text>
      <Text style={{ color: '#FFFFFF', fontSize: 22, fontWeight: '600', textAlign: 'center' }}>{reason}</Text>
      {result.guest ? (
        <View style={{ alignItems: 'center', gap: theme.space(0.5) }}>
          <Text style={{ color: '#FFFFFF', fontSize: 26, fontWeight: '700', textAlign: 'center' }}>{result.guest.name}</Text>
          {result.guest.company ? <Text style={{ color: '#FFFFFF', fontSize: 18, textAlign: 'center' }}>{result.guest.company}</Text> : null}
          {result.party_size ? (
            <Text style={{ color: '#FFFFFF', fontSize: 22, fontWeight: '700', textAlign: 'center' }}>
              {t('scan.persons', { count: result.party_size })}
            </Text>
          ) : null}
        </View>
      ) : null}
    </Pressable>
  );
}
