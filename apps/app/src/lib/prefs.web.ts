/** Web: preferences in localStorage, best effort (private mode or in-app browsers may block it). */
function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export async function getPref(key: string): Promise<string | null> {
  return storage()?.getItem(`event-pass.${key}`) ?? null;
}

export async function setPref(key: string, value: string | null): Promise<void> {
  const s = storage();
  if (!s) return;
  if (value === null) s.removeItem(`event-pass.${key}`);
  else s.setItem(`event-pass.${key}`, value);
}
