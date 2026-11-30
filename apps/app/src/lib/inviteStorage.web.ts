/**
 * Web: best effort only (private mode, in-app browsers may drop it). The personal link
 * is the real credential on the web, so nothing depends on this value surviving.
 */
const KEY = 'event-pass.invite_token';

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export async function saveInviteToken(token: string): Promise<void> {
  storage()?.setItem(KEY, token);
}

export async function loadInviteToken(): Promise<string | null> {
  return storage()?.getItem(KEY) ?? null;
}

export async function clearInviteToken(): Promise<void> {
  storage()?.removeItem(KEY);
}
