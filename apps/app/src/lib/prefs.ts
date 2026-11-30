/** Native: small user preferences (not secrets) in the platform key store. Web: prefs.web.ts. */
import * as SecureStore from 'expo-secure-store';

export async function getPref(key: string): Promise<string | null> {
  return SecureStore.getItemAsync(`pref_${key}`);
}

export async function setPref(key: string, value: string | null): Promise<void> {
  if (value === null) await SecureStore.deleteItemAsync(`pref_${key}`);
  else await SecureStore.setItemAsync(`pref_${key}`, value);
}
