import { Pressable, Text as RNText, View } from 'react-native';
import { Icon } from '@/components/Icon';
import { useI18n } from '@/i18n/I18nProvider';
import { formatDay } from '@/lib/format';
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
  const reason = t(`scan.reason.${result.result}`, { time, day: result.valid_day ? formatDay(result.valid_day, locale) : '' });
  const white = { color: '#FFFFFF', textAlign: 'center' as const };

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
      <View style={{ width: 112, height: 112, borderRadius: 56, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={ok ? 'check' : 'x'} size={64} color="#FFFFFF" strokeWidth={3} />
      </View>
      <RNText style={[white, { fontSize: 44, fontWeight: '900', letterSpacing: 1 }]}>{ok ? t('scan.admitted') : t('scan.denied')}</RNText>
      <View style={{ backgroundColor: 'rgba(0,0,0,0.18)', borderRadius: theme.radius.pill, paddingHorizontal: theme.space(2), paddingVertical: theme.space(1) }}>
        <RNText style={[white, { fontSize: 20, fontWeight: '700' }]}>{reason}</RNText>
      </View>
      {result.guest ? (
        <View style={{ alignItems: 'center', gap: theme.space(0.5), marginTop: theme.space(1) }}>
          <RNText style={[white, { fontSize: 28, fontWeight: '800' }]}>{result.guest.name}</RNText>
          {result.guest.company ? <RNText style={[white, { fontSize: 18, opacity: 0.95 }]}>{result.guest.company}</RNText> : null}
          {result.party_size ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(1), marginTop: theme.space(1) }}>
              <Icon name="users" size={26} color="#FFFFFF" />
              <RNText style={[white, { fontSize: 24, fontWeight: '800' }]}>{t('scan.persons', { count: result.party_size })}</RNText>
            </View>
          ) : null}
        </View>
      ) : null}
    </Pressable>
  );
}
