/**
 * Native: the invite token lives in secure storage (Keychain / Keystore), see 4.4 and 3.4.
 * Web counterpart: inviteStorage.web.ts.
 */
import * as SecureStore from 'expo-secure-store';

const KEY = 'invite_token';

export async function saveInviteToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(KEY, token);
}

export async function loadInviteToken(): Promise<string | null> {
  return SecureStore.getItemAsync(KEY);
}

export async function clearInviteToken(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY);
}
