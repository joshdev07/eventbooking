import { useState } from 'react';
import { useRouter } from 'expo-router';
import { formatInviteCodeInput, normalizeInviteCode } from '@event-pass/schema/constants';
import { ApiRequestError, apiFetch, EVENT_SLUG } from '@/api/client';
import { Button, Screen, Text, TextField } from '@/components/ui';
import { useI18n } from '@/i18n/I18nProvider';
import { saveInviteToken } from '@/lib/inviteStorage';

/** Code entry (4.4): typed once after installing the app from the store, or when the link was lost. */
export default function CodeEntry() {
  const { t } = useI18n();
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
    <Screen>
      <Text variant="heading">{t('code.heading')}</Text>
      <Text>{t('code.body')}</Text>
      <TextField
        label={t('code.label')}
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
      <Button label={t('code.submit')} onPress={submit} busy={busy} />
    </Screen>
  );
}
