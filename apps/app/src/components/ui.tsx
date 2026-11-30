/**
 * Small themed building blocks. Accessibility basics (4.10): scalable text, touch targets
 * >= 44 px, labelled inputs, roles and states on controls, errors announced.
 */
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  Text as RNText,
  TextInput,
  View,
  type TextInputProps,
  type TextProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useI18n } from '@/i18n/I18nProvider';
import { useTheme } from '@/theme/ThemeProvider';

export function Screen({ children, showSettings = true }: { children: ReactNode; showSettings?: boolean }) {
  const { theme } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.surface }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, alignItems: 'center', padding: theme.space(3) }}>
        <View style={{ width: '100%', maxWidth: 560, gap: theme.space(2) }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: theme.minTouch }}>
            {theme.logoUrl ? (
              <Image source={{ uri: theme.logoUrl }} style={{ height: 40, width: 160 }} resizeMode="contain" accessibilityIgnoresInvertColors alt="" />
            ) : (
              <View />
            )}
            {showSettings ? (
              <LinkButton label={t('nav.settings')} onPress={() => router.push('/settings')} />
            ) : null}
          </View>
          {children}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

type Variant = 'body' | 'small' | 'heading' | 'display' | 'muted' | 'label';

export function Text({ variant = 'body', style, ...props }: TextProps & { variant?: Variant }) {
  const { theme } = useTheme();
  const size =
    variant === 'heading' ? theme.font.heading
    : variant === 'display' ? theme.font.display
    : variant === 'small' || variant === 'muted' ? theme.font.small
    : theme.font.body;
  return (
    <RNText
      role={variant === 'heading' || variant === 'display' ? 'heading' : undefined}
      style={[
        {
          color: variant === 'muted' ? theme.colors.muted : theme.colors.text,
          fontSize: size,
          fontWeight: variant === 'heading' || variant === 'display' ? '700' : variant === 'label' ? '600' : '400',
        },
        style,
      ]}
      {...props}
    />
  );
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled,
  busy,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  busy?: boolean;
}) {
  const { theme } = useTheme();
  const filled = variant !== 'secondary';
  const bg = variant === 'danger' ? theme.colors.danger : theme.colors.primary;
  const fg = variant === 'danger' ? '#FFFFFF' : theme.colors.onPrimary;
  return (
    <Pressable
      role="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: theme.minTouch,
        paddingHorizontal: theme.space(2),
        paddingVertical: theme.space(1),
        borderRadius: theme.radius,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: filled ? bg : 'transparent',
        borderWidth: filled ? 0 : 1,
        borderColor: theme.colors.line,
        opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
      })}
    >
      {busy ? (
        <ActivityIndicator color={filled ? fg : theme.colors.text} />
      ) : (
        <RNText style={{ color: filled ? fg : theme.colors.text, fontSize: theme.font.body, fontWeight: '600', textAlign: 'center' }}>
          {label}
        </RNText>
      )}
    </Pressable>
  );
}

export function LinkButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { theme } = useTheme();
  return (
    <Pressable
      role="link"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={8}
      style={{ minHeight: theme.minTouch, justifyContent: 'center', paddingHorizontal: theme.space(1) }}
    >
      <RNText style={{ color: theme.colors.accent, fontSize: theme.font.body, textDecorationLine: 'underline' }}>{label}</RNText>
    </Pressable>
  );
}

export function TextField({
  label,
  error,
  hint,
  ...props
}: TextInputProps & { label: string; error?: string | null; hint?: string }) {
  const { theme } = useTheme();
  const editable = props.editable !== false;
  return (
    <View style={{ gap: theme.space(0.5) }}>
      <Text variant="label">{label}</Text>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={hint}
        placeholderTextColor={theme.colors.muted}
        style={{
          minHeight: theme.minTouch,
          borderWidth: 1,
          borderColor: error ? theme.colors.danger : theme.colors.line,
          borderRadius: theme.radius,
          paddingHorizontal: theme.space(1.5),
          fontSize: theme.font.body,
          color: editable ? theme.colors.text : theme.colors.muted,
          backgroundColor: theme.colors.surface,
        }}
        {...props}
      />
      {hint ? <Text variant="muted">{hint}</Text> : null}
      {error ? <ErrorText>{error}</ErrorText> : null}
    </View>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  const { theme } = useTheme();
  return (
    <Text variant="small" role="alert" accessibilityLiveRegion="assertive" style={{ color: theme.colors.danger }}>
      {children}
    </Text>
  );
}

/** Single-choice list (radio group). */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  error,
}: {
  label: string;
  value: T | null;
  options: { value: T; label: string; detail?: string; disabled?: boolean }[];
  onChange: (v: T) => void;
  error?: string | null;
}) {
  const { theme } = useTheme();
  return (
    <View role="radiogroup" accessibilityLabel={label} style={{ gap: theme.space(1) }}>
      <Text variant="label">{label}</Text>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            role="radio"
            accessibilityState={{ checked: selected, disabled: !!o.disabled }}
            accessibilityLabel={o.detail ? `${o.label}, ${o.detail}` : o.label}
            disabled={o.disabled}
            onPress={() => onChange(o.value)}
            style={{
              minHeight: theme.minTouch,
              flexDirection: 'row',
              alignItems: 'center',
              gap: theme.space(1.5),
              padding: theme.space(1.5),
              borderWidth: selected ? 2 : 1,
              borderColor: selected ? theme.colors.primary : theme.colors.line,
              borderRadius: theme.radius,
              opacity: o.disabled ? 0.5 : 1,
            }}
          >
            <View
              style={{
                width: 22,
                height: 22,
                borderRadius: 11,
                borderWidth: 2,
                borderColor: selected ? theme.colors.primary : theme.colors.muted,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {selected ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: theme.colors.primary }} /> : null}
            </View>
            <View style={{ flex: 1 }}>
              <Text>{o.label}</Text>
              {o.detail ? <Text variant="muted">{o.detail}</Text> : null}
            </View>
          </Pressable>
        );
      })}
      {error ? <ErrorText>{error}</ErrorText> : null}
    </View>
  );
}

export function Checkbox({
  label,
  checked,
  onChange,
  error,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  error?: string | null;
}) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.space(0.5) }}>
      <Pressable
        role="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel={label}
        onPress={() => onChange(!checked)}
        style={{ minHeight: theme.minTouch, flexDirection: 'row', alignItems: 'flex-start', gap: theme.space(1.5), paddingVertical: theme.space(1) }}
      >
        <View
          style={{
            width: 24,
            height: 24,
            marginTop: 2,
            borderRadius: 4,
            borderWidth: 2,
            borderColor: error ? theme.colors.danger : checked ? theme.colors.primary : theme.colors.muted,
            backgroundColor: checked ? theme.colors.primary : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {checked ? <RNText style={{ color: theme.colors.onPrimary, fontWeight: '700' }}>✓</RNText> : null}
        </View>
        <Text style={{ flex: 1 }}>{label}</Text>
      </Pressable>
      {error ? <ErrorText>{error}</ErrorText> : null}
    </View>
  );
}

export function Stepper({
  label,
  value,
  min,
  max,
  onChange,
  hint,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  hint?: string;
}) {
  const { theme } = useTheme();
  const btn = (text: string, next: number, disabled: boolean, a11y: string) => (
    <Pressable
      role="button"
      accessibilityLabel={a11y}
      disabled={disabled}
      onPress={() => onChange(next)}
      style={{
        width: theme.minTouch,
        height: theme.minTouch,
        borderRadius: theme.radius,
        borderWidth: 1,
        borderColor: theme.colors.line,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.4 : 1,
      }}
    >
      <RNText style={{ fontSize: theme.font.heading, color: theme.colors.text }}>{text}</RNText>
    </Pressable>
  );
  return (
    <View style={{ gap: theme.space(0.5) }}>
      <Text variant="label">{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(2) }}>
        {btn('−', value - 1, value <= min, `${label} −`)}
        <Text variant="heading" accessibilityLiveRegion="polite" accessibilityLabel={`${label}: ${value}`}>
          {value}
        </Text>
        {btn('+', value + 1, value >= max, `${label} +`)}
      </View>
      {hint ? <Text variant="muted">{hint}</Text> : null}
    </View>
  );
}

export function Card({ children }: { children: ReactNode }) {
  const { theme } = useTheme();
  return (
    <View style={{ borderWidth: 1, borderColor: theme.colors.line, borderRadius: theme.radius, padding: theme.space(2), gap: theme.space(1) }}>
      {children}
    </View>
  );
}

export function Row({ label, value }: { label: string; value: string }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: theme.space(2), flexWrap: 'wrap' }}>
      <Text variant="muted">{label}</Text>
      <Text variant="label">{value}</Text>
    </View>
  );
}

export function Loading({ label }: { label: string }) {
  const { theme } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: theme.space(1), paddingVertical: theme.space(4) }} accessibilityLiveRegion="polite">
      <ActivityIndicator color={theme.colors.primary} />
      <Text variant="muted">{label}</Text>
    </View>
  );
}
