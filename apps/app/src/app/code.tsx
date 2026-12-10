import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { formatInviteCodeInput, normalizeInviteCode } from '@event-pass/schema/constants';
import { ApiRequestError, apiFetch, EVENT_SLUG } from '@/api/client';
import { Button, Card, Screen, Text, TextField } from '@/components/ui';
import { Icon } from '@/components/Icon';
import { useTheme } from '@/theme/ThemeProvider';
import { useI18n } from '@/i18n/I18nProvider';
import { saveInviteToken } from '@/lib/inviteStorage';

/** Code entry (4.4): typed once after installing the app from the store, or when the link was lost. */
export default function CodeEntry() {
  const { t } = useI18n();
  const { theme } = useTheme();
  const router = useRouter();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const normalized = normalizeInviteCode(code);
    if (!normalized) {
      setError(t('code.invalid'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { invite_token } = await apiFetch<{ invite_token: string }>('/v1/public/code/resolve', {
        method: 'POST',
        body: { event_slug: EVENT_SLUG, code: normalized },
      });
      await saveInviteToken(invite_token);
      router.replace({ pathname: '/i/[token]', params: { token: invite_token } });
    } catch (e) {
      if (e instanceof ApiRequestError && e.code === 'network_error') setError(t('error.network'));
      else if (e instanceof ApiRequestError && e.status === 429) setError(t('code.tooMany'));
      else setError(t('code.invalid'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      title={t('code.heading')}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      footer={<Button label={t('code.submit')} icon="key" onPress={submit} busy={busy} style={{ flex: 1 }} />}
    >
      <Card style={{ alignItems: 'center', paddingVertical: theme.space(3) }}>
        <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: theme.colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="key" size={30} color={theme.colors.primary} />
        </View>
        <Text variant="heading" style={{ textAlign: 'center' }}>{t('code.heading')}</Text>
        <Text variant="muted" style={{ textAlign: 'center', fontSize: theme.font.body }}>{t('code.body')}</Text>
        <View style={{ alignSelf: 'stretch' }}>
          <TextField
            label={t('code.label')}
            large
            value={code}
            onChangeText={(text) => {
              // Live format: caps, dash after 4, max 8 characters. No maxLength here: it would cut
              // a pasted "abcd efgh" before the formatter could tidy it up.
              setCode(formatInviteCodeInput(text));
              if (error) setError(null);
            }}
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="off"
            spellCheck={false}
            placeholder="ABCD-EFGH"
            error={error}
            onSubmitEditing={submit}
            returnKeyType="go"
          />
        </View>
      </Card>
    </Screen>
  );
}
