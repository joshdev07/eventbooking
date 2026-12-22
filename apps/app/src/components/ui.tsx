/**
 * UI kit in a modern ticketing style: soft page background, white rounded cards, a gradient
 * event header, date tiles, a sticky booking bar and a ticket card. All colours come from theme
 * tokens (event palette). Accessibility basics (4.10): scalable text, touch targets >= 44 px,
 * labelled inputs, roles and states on controls, errors announced, status never by colour alone.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text as RNText,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type ViewStyle,
  type HostInstance,
  type ScrollViewInstance,
} from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop, SvgXml } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useI18n } from '@/i18n/I18nProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { Icon, type IconName } from './Icon';

const MAX_WIDTH = 560;
const SVG_DATA_URI = 'data:image/svg+xml;utf8,';

/** SVG logos come as data URIs (self-hosted, CSP-safe). <Image> cannot draw SVG on iOS/Android, so
 * they go through react-native-svg; `currentColor` in the file follows the theme's text colour. */
function svgLogo(uri: string): string | null {
  if (!uri.startsWith(SVG_DATA_URI)) return null;
  try {
    return decodeURIComponent(uri.slice(SVG_DATA_URI.length));
  } catch {
    return null;
  }
}
/** Desktop pages (admin portal on the web). */
const WIDE_MAX_WIDTH = 1080;

// ---------------------------------------------------------------- layout

export function Screen({
  children,
  title,
  onBack,
  showSettings = true,
  showHome = true,
  footer,
  wide = false,
  onRefresh,
  headerRight,
}: {
  children: ReactNode;
  /** Small title in the top bar. */
  title?: string;
  /** Shows a back button in the top bar. */
  onBack?: () => void;
  showSettings?: boolean;
  /** Home button in the top bar (off on the home screen itself). */
  showHome?: boolean;
  /** Sticky area at the bottom (booking bar). */
  footer?: ReactNode;
  /** Wider content column for desktop pages (admin portal). */
  wide?: boolean;
  /** Swipe down to reload (native apps; browsers have their own reload). */
  onRefresh?: () => Promise<void>;
  /** Extra button at the right end of the top bar (admin menu on phones). */
  headerRight?: ReactNode;
}) {
  const { theme } = useTheme();
  const maxWidth = wide ? WIDE_MAX_WIDTH : MAX_WIDTH;
  const [refreshing, setRefreshing] = useState(false);
  const pull = useCallback(async () => {
    if (!onRefresh) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  }, [onRefresh]);

  // Keyboard: the field being typed into must stay visible (e.g. the team PIN below the event list).
  // When the keyboard opens, scroll that field up into the top part of the screen.
  const scrollRef = useRef<ScrollViewInstance>(null);
  const contentRef = useRef<HostInstance>(null);
  const scrollY = useRef(0);
  // Android (edge-to-edge): the screen does not shrink for the keyboard, so a short page has nothing to
  // scroll. Add room below the content while the keyboard is open, then the field can move above it.
  const [keyboardRoom, setKeyboardRoom] = useState(0);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardRoom(0));
    const sub = Keyboard.addListener('keyboardDidShow', (e) => {
      if (Platform.OS === 'android') setKeyboardRoom(e.endCoordinates.height);
      const input = TextInput.State.currentlyFocusedInput();
      const content = contentRef.current;
      if (!input || !content) return;
      setTimeout(() => {
        input.measureLayout(
          content,
          (_x, y) => {
            if (y - scrollY.current > 160) scrollRef.current?.scrollTo({ y: Math.max(0, y - 120), animated: true });
          },
          () => undefined,
        );
      }, 150);
    });
    return () => {
      sub.remove();
      hide.remove();
    };
  }, []);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.background }} edges={['top', 'left', 'right']}>
      <TopBar title={title} onBack={onBack} showSettings={showSettings} showHome={showHome} maxWidth={maxWidth} right={headerRight} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        ref={scrollRef}
        onScroll={(e) => {
          scrollY.current = e.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={64}
        contentContainerStyle={{ flexGrow: 1, alignItems: 'center', paddingHorizontal: theme.space(2), paddingBottom: theme.space(4) + keyboardRoom }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? (
            <RefreshControl refreshing={refreshing} onRefresh={() => void pull()} colors={[theme.colors.primary]} tintColor={theme.colors.primary} />
          ) : undefined
        }
      >
        <View ref={contentRef} style={{ width: '100%', maxWidth, gap: theme.space(2) }}>{children}</View>
      </ScrollView>
      {footer ? <BottomBar>{footer}</BottomBar> : <SafeAreaView edges={['bottom']} />}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function TopBar({ title, onBack, showSettings, showHome, maxWidth, right }: { title?: string; onBack?: () => void; showSettings: boolean; showHome: boolean; maxWidth: number; right?: ReactNode }) {
  const { theme } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const goHome = () => router.replace('/');
  return (
    <View style={{ alignItems: 'center', paddingHorizontal: theme.space(1) }}>
      <View style={{ width: '100%', maxWidth: maxWidth + theme.space(2), flexDirection: 'row', alignItems: 'center', minHeight: 56, gap: theme.space(0.5) }}>
        {onBack ? (
          <IconButton icon="back" label={t('nav.back')} onPress={onBack} />
        ) : (
          // The app name / event logo leads home, as in most apps.
          <Pressable
            role="link"
            accessibilityLabel={t('nav.home')}
            onPress={goHome}
            disabled={!showHome}
            hitSlop={6}
            style={{ minHeight: 44, justifyContent: 'center', marginLeft: theme.space(1) }}
          >
            {theme.logoUrl && svgLogo(theme.logoUrl) ? (
              <SvgXml xml={svgLogo(theme.logoUrl)} height={18} width={150} color={theme.colors.text} preserveAspectRatio="xMinYMid meet" />
            ) : theme.logoUrl ? (
              <Image source={{ uri: theme.logoUrl }} style={{ height: 32, width: 120 }} resizeMode="contain" alt="" />
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(1) }}>
                <View style={{ width: 28, height: 28, borderRadius: 8, backgroundColor: theme.colors.primary, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="ticket" size={16} color={theme.colors.onPrimary} />
                </View>
                <RNText style={{ color: theme.colors.text, fontSize: theme.font.title, fontWeight: '800', letterSpacing: -0.3 }}>{t('app.title')}</RNText>
              </View>
            )}
          </Pressable>
        )}
        <RNText numberOfLines={1} role="heading" style={{ flex: 1, color: theme.colors.text, fontSize: theme.font.title, fontWeight: '700' }}>
          {onBack ? title ?? '' : ''}
        </RNText>
        {showHome ? <IconButton icon="home" label={t('nav.home')} onPress={goHome} /> : null}
        {showSettings ? <IconButton icon="settings" label={t('nav.settings')} onPress={() => router.push('/settings')} /> : null}
        {right}
      </View>
    </View>
  );
}

export function IconButton({ icon, label, onPress, tone = 'default' }: { icon: IconName; label: string; onPress: () => void; tone?: 'default' | 'onHero' }) {
  const { theme } = useTheme();
  const color = tone === 'onHero' ? theme.colors.onHero : theme.colors.text;
  return (
    <Pressable
      role="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? theme.colors.primarySoft : 'transparent',
      })}
    >
      <Icon name={icon} size={22} color={color} />
    </Pressable>
  );
}

/** Sticky bar at the bottom of the screen (summary + main action), like a checkout bar. */
export function BottomBar({ children }: { children: ReactNode }) {
  const { theme } = useTheme();
  return (
    <SafeAreaView
      edges={['bottom']}
      style={[{ backgroundColor: theme.colors.card, borderTopWidth: 1, borderTopColor: theme.colors.line }, theme.shadow]}
    >
      <View style={{ alignItems: 'center', paddingHorizontal: theme.space(2), paddingVertical: theme.space(1.5) }}>
        <View style={{ width: '100%', maxWidth: MAX_WIDTH, flexDirection: 'row', alignItems: 'center', gap: theme.space(2) }}>{children}</View>
      </View>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------- text

type Variant = 'body' | 'small' | 'title' | 'heading' | 'display' | 'muted' | 'label' | 'overline';

export function Text({ variant = 'body', style, ...props }: TextProps & { variant?: Variant }) {
  const { theme } = useTheme();
  const map: Record<Variant, { fontSize: number; fontWeight: '400' | '500' | '600' | '700' | '800'; color: string; letterSpacing?: number }> = {
    body: { fontSize: theme.font.body, fontWeight: '400', color: theme.colors.text },
    small: { fontSize: theme.font.small, fontWeight: '400', color: theme.colors.text },
    muted: { fontSize: theme.font.small, fontWeight: '400', color: theme.colors.muted },
    label: { fontSize: theme.font.body, fontWeight: '600', color: theme.colors.text },
    title: { fontSize: theme.font.title, fontWeight: '700', color: theme.colors.text },
    heading: { fontSize: theme.font.heading, fontWeight: '800', color: theme.colors.text, letterSpacing: -0.4 },
    display: { fontSize: theme.font.display, fontWeight: '800', color: theme.colors.text, letterSpacing: -0.6 },
    overline: { fontSize: 12, fontWeight: '700', color: theme.colors.muted, letterSpacing: 1 },
  };
  const isHeading = variant === 'heading' || variant === 'display' || variant === 'title';
  return <RNText role={isHeading ? 'heading' : undefined} style={[map[variant], style]} {...props} />;
}

export function ErrorText({ children }: { children: ReactNode }) {
  const { theme } = useTheme();
  return (
    <RNText role="alert" accessibilityLiveRegion="assertive" style={{ color: theme.colors.danger, fontSize: theme.font.small, fontWeight: '500' }}>
      {children}
    </RNText>
  );
}

// ---------------------------------------------------------------- surfaces

export function Card({ children, style, padded = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const { theme } = useTheme();
  return (
    <View
      style={[
        { backgroundColor: theme.colors.card, borderRadius: theme.radius.lg, padding: padded ? theme.space(2) : 0, gap: theme.space(1.5) },
        theme.shadow,
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** Event header with the event's gradient (primary -> accent). */
export function Hero({ children }: { children: ReactNode }) {
  const { theme } = useTheme();
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <View style={[{ borderRadius: theme.radius.lg, overflow: 'hidden', backgroundColor: theme.colors.heroFrom }, theme.shadow]}>
      <Svg style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={`hero${id}`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={theme.colors.heroFrom} />
            <Stop offset="1" stopColor={theme.colors.heroTo} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#hero${id})`} />
      </Svg>
      <View style={{ padding: theme.space(3), gap: theme.space(1.5) }}>{children}</View>
    </View>
  );
}

export function HeroText({ variant = 'body', children }: { variant?: 'overline' | 'title' | 'body'; children: ReactNode }) {
  const { theme } = useTheme();
  const style =
    variant === 'title'
      ? { fontSize: 28, fontWeight: '800' as const, letterSpacing: -0.6 }
      : variant === 'overline'
        ? { fontSize: 12, fontWeight: '700' as const, letterSpacing: 1.2, opacity: 0.85 }
        : { fontSize: theme.font.body, fontWeight: '500' as const, opacity: 0.95 };
  return (
    <RNText role={variant === 'title' ? 'heading' : undefined} style={[{ color: theme.colors.onHero }, style]}>
      {children}
    </RNText>
  );
}

/** Icon + text line, e.g. date or location. */
export function MetaLine({ icon, children, onHero = false }: { icon: IconName; children: ReactNode; onHero?: boolean }) {
  const { theme } = useTheme();
  const color = onHero ? theme.colors.onHero : theme.colors.muted;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(1) }}>
      <Icon name={icon} size={18} color={color} />
      <RNText style={{ color: onHero ? theme.colors.onHero : theme.colors.text, fontSize: theme.font.body, fontWeight: '500', flexShrink: 1 }}>
        {children}
      </RNText>
    </View>
  );
}

export function Row({ label, value, icon }: { label: string; value: string; icon?: IconName }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.space(2), flexWrap: 'wrap' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(1) }}>
        {icon ? <Icon name={icon} size={18} color={theme.colors.muted} /> : null}
        <Text variant="muted" style={{ fontSize: theme.font.body }}>{label}</Text>
      </View>
      <Text variant="label" style={{ flexShrink: 1, textAlign: 'right' }}>{value}</Text>
    </View>
  );
}

export function Divider() {
  const { theme } = useTheme();
  return <View style={{ height: 1, backgroundColor: theme.colors.line }} />;
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'ok' | 'warning' | 'danger' | 'primary' }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const [bg, fg] = {
    neutral: [c.background, c.muted],
    ok: [c.okSoft, c.ok],
    warning: [c.warningSoft, c.warning],
    danger: [c.dangerSoft, c.danger],
    primary: [c.primarySoft, c.primary],
  }[tone];
  return (
    <View style={{ alignSelf: 'flex-start', backgroundColor: bg, borderRadius: theme.radius.pill, paddingHorizontal: 10, paddingVertical: 4 }}>
      <RNText style={{ color: fg, fontSize: 12, fontWeight: '700' }}>{children}</RNText>
    </View>
  );
}

/** Coloured message box with icon: info, success, warning or error. */
export function Notice({ tone = 'info', icon, children }: { tone?: 'info' | 'ok' | 'warning' | 'danger'; icon?: IconName; children: ReactNode }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const [bg, fg, defIcon] = {
    info: [c.primarySoft, c.primary, 'ticket'],
    ok: [c.okSoft, c.ok, 'check'],
    warning: [c.warningSoft, c.warning, 'calendar'],
    danger: [c.dangerSoft, c.danger, 'x'],
  }[tone] as [string, string, IconName];
  return (
    <View
      role={tone === 'danger' ? 'alert' : undefined}
      accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', gap: theme.space(1.5), backgroundColor: bg, borderRadius: theme.radius.md, padding: theme.space(1.5), alignItems: 'flex-start' }}
    >
      <Icon name={icon ?? defIcon} size={20} color={fg} />
      <RNText style={{ flex: 1, color: theme.colors.text, fontSize: theme.font.body, lineHeight: 22 }}>{children}</RNText>
    </View>
  );
}

// ---------------------------------------------------------------- controls

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled,
  busy,
  icon,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'accent';
  disabled?: boolean;
  busy?: boolean;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const look = {
    primary: { bg: c.primary, fg: c.onPrimary, border: 'transparent' },
    accent: { bg: c.accent, fg: c.onAccent, border: 'transparent' },
    danger: { bg: c.danger, fg: '#FFFFFF', border: 'transparent' },
    secondary: { bg: c.card, fg: c.text, border: c.line },
    ghost: { bg: 'transparent', fg: c.primary, border: 'transparent' },
  }[variant];
  return (
    <Pressable
      role="button"
      accessibilityLabel={label}
      aria-disabled={!!disabled}
      aria-busy={!!busy}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minHeight: 52,
          paddingHorizontal: theme.space(2.5),
          borderRadius: theme.radius.md,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: theme.space(1),
          backgroundColor: look.bg,
          borderWidth: 1.5,
          borderColor: look.border,
          opacity: disabled ? 0.45 : pressed ? 0.88 : 1,
          transform: [{ scale: pressed ? 0.985 : 1 }],
        },
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={look.fg} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={20} color={look.fg} /> : null}
          <RNText style={{ color: look.fg, fontSize: theme.font.body, fontWeight: '700', textAlign: 'center' }}>{label}</RNText>
        </>
      )}
    </Pressable>
  );
}

export function LinkButton({ label, onPress, icon }: { label: string; onPress: () => void; icon?: IconName }) {
  const { theme } = useTheme();
  return (
    <Pressable
      role="link"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={8}
      style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: theme.space(0.75), alignSelf: 'flex-start' }}
    >
      {icon ? <Icon name={icon} size={18} color={theme.colors.primary} /> : null}
      <RNText style={{ color: theme.colors.primary, fontSize: theme.font.body, fontWeight: '600', textDecorationLine: 'underline' }}>{label}</RNText>
    </Pressable>
  );
}

export function TextField({
  label,
  error,
  hint,
  large,
  ...props
}: TextInputProps & { label: string; error?: string | null; hint?: string; large?: boolean }) {
  const { theme } = useTheme();
  const { t, locale } = useI18n();
  const editable = props.editable !== false;
  // Password and PIN fields get an eye button to show or hide what was typed.
  const secret = !!props.secureTextEntry;
  const [shown, setShown] = useState(false);
  const eyeSpace = secret ? 48 : 0;
  return (
    <View style={{ gap: theme.space(0.75) }}>
      <Text variant="label" style={{ fontSize: theme.font.small }}>{label}</Text>
      <View style={{ justifyContent: 'center' }}>
        <TextInput
          accessibilityLabel={label}
          accessibilityHint={hint}
          placeholderTextColor={theme.colors.muted}
          style={{
            minHeight: large ? 64 : 52,
            borderWidth: 1.5,
            borderColor: error ? theme.colors.danger : theme.colors.line,
            borderRadius: theme.radius.md,
            paddingLeft: theme.space(2) + (large ? eyeSpace : 0),
            paddingRight: theme.space(2) + eyeSpace,
            fontSize: large ? 26 : theme.font.body,
            fontWeight: large ? '700' : '400',
            letterSpacing: large ? 3 : 0,
            textAlign: large ? 'center' : 'left',
            color: editable ? theme.colors.text : theme.colors.muted,
            backgroundColor: editable ? theme.colors.card : theme.colors.background,
          }}
          {...props}
          secureTextEntry={secret && !shown}
        />
        {secret ? (
          <Pressable
            role="button"
            aria-pressed={shown}
            accessibilityLabel={t(shown ? 'field.hide' : 'field.show', { label: locale === 'en' ? label.charAt(0).toLowerCase() + label.slice(1) : label })}
            onPress={() => setShown((s) => !s)}
            hitSlop={4}
            style={({ pressed }) => ({
              position: 'absolute',
              right: 4,
              width: 44,
              height: 44,
              borderRadius: 22,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: pressed ? theme.colors.primarySoft : 'transparent',
            })}
          >
            <Icon name={shown ? 'eyeOff' : 'eye'} size={22} color={theme.colors.muted} />
          </Pressable>
        ) : null}
      </View>
      {hint ? <Text variant="muted">{hint}</Text> : null}
      {error ? <ErrorText>{error}</ErrorText> : null}
    </View>
  );
}

/** Single choice as a list of cards (radio group). */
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
      <Text variant="label" style={{ fontSize: theme.font.small }}>{label}</Text>
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            role="radio"
            aria-checked={selected}
            aria-disabled={!!o.disabled}
            accessibilityLabel={o.detail ? `${o.label}, ${o.detail}` : o.label}
            disabled={o.disabled}
            onPress={() => onChange(o.value)}
            style={{
              minHeight: 56,
              flexDirection: 'row',
              alignItems: 'center',
              gap: theme.space(1.5),
              padding: theme.space(1.5),
              borderWidth: selected ? 2 : 1.5,
              borderColor: selected ? theme.colors.primary : theme.colors.line,
              backgroundColor: selected ? theme.colors.primarySoft : theme.colors.card,
              borderRadius: theme.radius.md,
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
              <Text variant="label">{o.label}</Text>
              {o.detail ? <Text variant="muted">{o.detail}</Text> : null}
            </View>
          </Pressable>
        );
      })}
      {error ? <ErrorText>{error}</ErrorText> : null}
    </View>
  );
}

export interface DateTileOption {
  value: string;
  weekday: string;
  dayNumber: string;
  month: string;
  /** e.g. "143 free" / "Almost full" / "Full" */
  status: string;
  tone: 'ok' | 'warning' | 'danger';
  disabled?: boolean;
  a11yLabel: string;
}

/** Horizontal date tiles, the day picker of ticketing apps. Radio group for screen readers. */
export function DateTiles({ label, value, options, onChange, error }: { label: string; value: string | null; options: DateTileOption[]; onChange: (v: string) => void; error?: string | null }) {
  const { theme } = useTheme();
  const c = theme.colors;
  return (
    <View style={{ gap: theme.space(1) }}>
      <Text variant="label" style={{ fontSize: theme.font.small }}>{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: theme.space(1.5), paddingVertical: 4 }}>
        <View role="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', gap: theme.space(1.5) }}>
          {options.map((o) => {
            const selected = o.value === value;
            const dot = { ok: c.ok, warning: c.warning, danger: c.danger }[o.tone];
            return (
              <Pressable
                key={o.value}
                role="radio"
                aria-checked={selected}
            aria-disabled={!!o.disabled}
                accessibilityLabel={o.a11yLabel}
                disabled={o.disabled}
                onPress={() => onChange(o.value)}
                style={{
                  width: 104,
                  borderRadius: theme.radius.md,
                  borderWidth: 2,
                  borderColor: selected ? c.primary : c.line,
                  backgroundColor: selected ? c.primary : c.card,
                  paddingVertical: theme.space(1.5),
                  alignItems: 'center',
                  gap: 2,
                  opacity: o.disabled ? 0.45 : 1,
                }}
              >
                <RNText style={{ fontSize: 12, fontWeight: '700', letterSpacing: 0.8, color: selected ? c.onPrimary : c.muted }}>{o.weekday}</RNText>
                <RNText style={{ fontSize: 30, fontWeight: '800', color: selected ? c.onPrimary : c.text }}>{o.dayNumber}</RNText>
                <RNText style={{ fontSize: 13, fontWeight: '600', color: selected ? c.onPrimary : c.text }}>{o.month}</RNText>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}>
                  <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: selected ? c.onPrimary : dot }} />
                  <RNText numberOfLines={1} style={{ fontSize: 11, fontWeight: '600', color: selected ? c.onPrimary : dot }}>{o.status}</RNText>
                </View>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
      {error ? <ErrorText>{error}</ErrorText> : null}
    </View>
  );
}

export function Checkbox({ label, checked, onChange, error }: { label: string; checked: boolean; onChange: (v: boolean) => void; error?: string | null }) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.space(0.5) }}>
      <Pressable
        role="checkbox"
        aria-checked={checked}
        accessibilityLabel={label}
        onPress={() => onChange(!checked)}
        style={{ minHeight: theme.minTouch, flexDirection: 'row', alignItems: 'flex-start', gap: theme.space(1.5), paddingVertical: theme.space(0.5) }}
      >
        <View
          style={{
            width: 24,
            height: 24,
            marginTop: 1,
            borderRadius: 7,
            borderWidth: 2,
            borderColor: error ? theme.colors.danger : checked ? theme.colors.primary : theme.colors.muted,
            backgroundColor: checked ? theme.colors.primary : theme.colors.card,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {checked ? <Icon name="check" size={16} color={theme.colors.onPrimary} strokeWidth={3} /> : null}
        </View>
        <Text style={{ flex: 1, lineHeight: 22 }}>{label}</Text>
      </Pressable>
      {error ? <ErrorText>{error}</ErrorText> : null}
    </View>
  );
}

export function Stepper({ label, value, min, max, onChange, hint }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; hint?: string }) {
  const { theme } = useTheme();
  const btn = (icon: IconName, next: number, disabled: boolean, a11y: string) => (
    <Pressable
      role="button"
      accessibilityLabel={a11y}
      disabled={disabled}
      onPress={() => onChange(next)}
      style={{
        width: 44,
        height: 44,
        borderRadius: 22,
        borderWidth: 1.5,
        borderColor: disabled ? theme.colors.line : theme.colors.primary,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.4 : 1,
      }}
    >
      <Icon name={icon} size={20} color={theme.colors.primary} />
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.space(2) }}>
      <View style={{ flex: 1 }}>
        <Text variant="label">{label}</Text>
        {hint ? <Text variant="muted">{hint}</Text> : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(1.5) }}>
        {btn('minus', value - 1, value <= min, `${label} −`)}
        <Text variant="title" accessibilityLiveRegion="polite" accessibilityLabel={`${label}: ${value}`} style={{ minWidth: 24, textAlign: 'center' }}>
          {value}
        </Text>
        {btn('plus', value + 1, value >= max, `${label} +`)}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- team area

export function StatTile({ label, value, sub, tone = 'neutral' }: { label: string; value: string; sub?: string; tone?: 'neutral' | 'primary' | 'ok' }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const bg = tone === 'primary' ? c.primary : tone === 'ok' ? c.okSoft : c.card;
  const fg = tone === 'primary' ? c.onPrimary : c.text;
  return (
    <View style={[{ flex: 1, minWidth: 140, backgroundColor: bg, borderRadius: theme.radius.lg, padding: theme.space(2), gap: 2 }, theme.shadow]}>
      <RNText style={{ color: tone === 'primary' ? c.onPrimary : c.muted, fontSize: 12, fontWeight: '700', letterSpacing: 0.8 }}>{label}</RNText>
      <RNText style={{ color: fg, fontSize: 32, fontWeight: '800', letterSpacing: -0.6 }}>{value}</RNText>
      {sub ? <RNText style={{ color: tone === 'primary' ? c.onPrimary : c.muted, fontSize: theme.font.small }}>{sub}</RNText> : null}
    </View>
  );
}

/** Big tappable row with icon and chevron (menu entry). */
export function ActionRow({ icon, label, sub, onPress, busy, tone = 'default' }: { icon: IconName; label: string; sub?: string; onPress: () => void; busy?: boolean; tone?: 'default' | 'primary' }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const primary = tone === 'primary';
  return (
    <Pressable
      role="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={busy}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.space(1.5),
          minHeight: 64,
          padding: theme.space(1.5),
          borderRadius: theme.radius.lg,
          backgroundColor: primary ? c.primary : c.card,
          opacity: pressed ? 0.9 : 1,
        },
        theme.shadow,
      ]}
    >
      <View style={{ width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: primary ? 'rgba(255,255,255,0.18)' : c.primarySoft }}>
        <Icon name={icon} size={22} color={primary ? c.onPrimary : c.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <RNText style={{ color: primary ? c.onPrimary : c.text, fontSize: theme.font.body, fontWeight: '700' }}>{label}</RNText>
        {sub ? <RNText style={{ color: primary ? c.onPrimary : c.muted, fontSize: theme.font.small }}>{sub}</RNText> : null}
      </View>
      {busy ? <ActivityIndicator color={primary ? c.onPrimary : c.primary} /> : <Icon name="chevron" size={20} color={primary ? c.onPrimary : c.muted} />}
    </Pressable>
  );
}

// ---------------------------------------------------------------- states

export function Loading({ label }: { label: string }) {
  const { theme } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: theme.space(1.5), paddingVertical: theme.space(6) }} accessibilityLiveRegion="polite">
      <ActivityIndicator size="large" color={theme.colors.primary} />
      <Text variant="muted">{label}</Text>
    </View>
  );
}

export function EmptyState({ icon, title, body, children }: { icon: IconName; title: string; body?: string; children?: ReactNode }) {
  const { theme } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: theme.space(1.5), paddingVertical: theme.space(5), paddingHorizontal: theme.space(2) }}>
      <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: theme.colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={32} color={theme.colors.primary} />
      </View>
      <Text variant="title" style={{ textAlign: 'center' }}>{title}</Text>
      {body ? <Text variant="muted" style={{ textAlign: 'center', fontSize: theme.font.body }}>{body}</Text> : null}
      {children ? <View style={{ alignSelf: 'stretch', gap: theme.space(1) }}>{children}</View> : null}
    </View>
  );
}
