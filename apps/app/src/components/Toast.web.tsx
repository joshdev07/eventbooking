/** Web toast: short message at the bottom of the window ("Link copied"), gone after a few seconds. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { View } from 'react-native';
import { Text } from '@/components/ui';
import { Icon } from '@/components/Icon';
import { useTheme } from '@/theme/ThemeProvider';

/** Short message at the bottom of the window ("Link copied"), gone after a few seconds. */
export function Toast({ message, tone = 'ok' }: { message: string | null; tone?: 'ok' | 'danger' }) {
  const { theme } = useTheme();
  if (!message) return null;
  const box = (
    <View
      pointerEvents="none"
      style={{ position: 'fixed' as 'absolute', left: 0, right: 0, bottom: theme.space(3), alignItems: 'center', zIndex: 1000, paddingHorizontal: theme.space(2) }}
    >
      <View
        role="status"
        aria-live="polite"
        style={[{
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.space(1),
          maxWidth: 480,
          paddingVertical: theme.space(1.25),
          paddingHorizontal: theme.space(2),
          borderRadius: theme.radius.md,
          backgroundColor: tone === 'ok' ? '#111827' : theme.colors.danger,
        }, theme.shadow]}
      >
        <Icon name={tone === 'ok' ? 'check' : 'x'} size={18} color="#FFFFFF" />
        <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>{message}</Text>
      </View>
    </View>
  );
  // Attached to the page itself, so it sits at the bottom of the window, not inside the scrolled list.
  return typeof document !== 'undefined' ? createPortal(box, document.body) : box;
}

/** Toast state: show(message) replaces the current one and hides it after `ms`. */
export function useToast(ms = 2600) {
  const [toast, setToast] = useState<{ message: string; tone: 'ok' | 'danger' } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((message: string, tone: 'ok' | 'danger' = 'ok') => {
    if (timer.current) clearTimeout(timer.current);
    setToast({ message, tone });
    timer.current = setTimeout(() => setToast(null), ms);
  }, [ms]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return { toast: <Toast message={toast?.message ?? null} tone={toast?.tone} />, show };
}

