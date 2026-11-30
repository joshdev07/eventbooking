/**
 * Camera QR scanner for the team area. expo-camera scans QR codes on iOS, Android and the web,
 * so one component serves all three; if web scanning proves unreliable on a browser (briefing
 * 4.9, checked in M2/M4), a Scanner.web.tsx with a dedicated web decoder replaces it there.
 */
import { Linking, Platform, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Button, Loading, Text } from '@/components/ui';
import { useI18n } from '@/i18n/I18nProvider';
import { useTheme } from '@/theme/ThemeProvider';

export function Scanner({ active, onScan, onUseSearch }: { active: boolean; onScan: (data: string) => void; onUseSearch: () => void }) {
  const { t } = useI18n();
  const { theme } = useTheme();
  const [permission, requestPermission] = useCameraPermissions();

  if (!permission) return <Loading label={t('scan.checking')} />;

  if (!permission.granted) {
    const blocked = !permission.canAskAgain;
    return (
      <View style={{ gap: theme.space(2) }}>
        <Text role="alert">{blocked ? t('scan.cameraDenied') : t('scan.cameraAsk')}</Text>
        {blocked ? (
          Platform.OS !== 'web' ? <Button label={t('scan.openSettings')} onPress={() => void Linking.openSettings()} /> : null
        ) : (
          <Button label={t('scan.cameraAllow')} onPress={() => void requestPermission()} />
        )}
        <Button label={t('scan.useSearch')} variant="secondary" onPress={onUseSearch} />
      </View>
    );
  }

  return (
    <View
      style={{
        width: '100%',
        aspectRatio: 1,
        borderRadius: theme.radius,
        overflow: 'hidden',
        backgroundColor: '#000000',
      }}
    >
      <CameraView
        style={{ flex: 1 }}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={active ? (r) => onScan(r.data) : undefined}
      />
      {/* Aiming frame */}
      <View
        pointerEvents="none"
        style={{ position: 'absolute', top: '15%', left: '15%', right: '15%', bottom: '15%', borderWidth: 3, borderColor: '#FFFFFF', borderRadius: 12 }}
      />
    </View>
  );
}
