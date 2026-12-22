/**
 * Native toast. Android: the system toast at the bottom of the screen. iOS has none; there the page
 * shows its own inline message, so nothing extra is drawn. Same API as Toast.web.tsx.
 */
import { useCallback } from 'react';
import { Platform, ToastAndroid } from 'react-native';

export function Toast(_props: { message: string | null; tone?: 'ok' | 'danger' }) {
  return null;
}

export function useToast(_ms = 2600) {
  const show = useCallback((message: string, _tone: 'ok' | 'danger' = 'ok') => {
    if (Platform.OS === 'android') ToastAndroid.show(message, ToastAndroid.LONG);
  }, []);
  return { toast: null, show };
}
