/**
 * Admin portal session (web only). The admin signs in with email + password and gets a session
 * token (`eas_...`). It is kept in sessionStorage only (gone when the tab is closed). The server
 * ends the session after 60 minutes without activity or 12 hours after sign-in; this tab also
 * signs out by itself after 60 minutes without a click or key press, so a forgotten tab does
 * not stay open. Every request goes to the normal admin API; the audit log records the admin.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ADMIN_SESSION_IDLE_MINUTES, ADMIN_USER_SCOPES } from '@event-pass/schema/constants';
import { ApiRequestError, apiFetch } from '@/api/client';

const STORAGE_KEY = 'event-pass.admin_session';
const IDLE_MS = ADMIN_SESSION_IDLE_MINUTES * 60_000;

type FetchInit = Parameters<typeof apiFetch>[1];

export interface AdminAccount {
  email: string;
  must_change_password: boolean;
}

interface AdminState {
  ready: boolean;
  account: AdminAccount | null;
  /** Why the last session ended (idle, signed out elsewhere), shown on the sign-in screen. */
  notice: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: (notice?: string | null) => Promise<void>;
  /** After the first password was changed. */
  passwordChanged: () => void;
  adminFetch: <T>(path: string, init?: FetchInit) => Promise<T>;
  /** Admins may do everything except deleting data (that stays CLI only). */
  can: (scope: string) => boolean;
}

const Ctx = createContext<AdminState | null>(null);

function store(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function AdminProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [account, setAccount] = useState<AdminAccount | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);
  const lastActivity = useRef(Date.now());

  const clear = useCallback((why: string | null) => {
    tokenRef.current = null;
    store()?.removeItem(STORAGE_KEY);
    setAccount(null);
    setNotice(why);
  }, []);

  const call = useCallback(<T,>(token: string, path: string, init: FetchInit = {}) =>
    apiFetch<T>(path, { ...init, headers: { ...init?.headers, Authorization: `Bearer ${token}` } }), []);

  const adminFetch = useCallback(
    async <T,>(path: string, init?: FetchInit): Promise<T> => {
      const token = tokenRef.current;
      if (!token) throw new ApiRequestError(401, 'unauthorized', 'Not signed in.');
      try {
        return await call<T>(token, path, init);
      } catch (e) {
        if (e instanceof ApiRequestError && e.status === 401) clear('You were signed out (no activity for a while, or signed out elsewhere). Please sign in again.');
        throw e;
      }
    },
    [call, clear],
  );

  const signIn = useCallback(async (email: string, password: string) => {
    const r = await apiFetch<{ token: string; admin: AdminAccount }>('/v1/admin/auth/login', { method: 'POST', body: { email: email.trim(), password } });
    tokenRef.current = r.token;
    store()?.setItem(STORAGE_KEY, r.token);
    lastActivity.current = Date.now();
    setNotice(null);
    setAccount(r.admin);
  }, []);

  const signOut = useCallback(async (why: string | null = null) => {
    const token = tokenRef.current;
    clear(why);
    if (token) await call(token, '/v1/admin/auth/logout', { method: 'POST' }).catch(() => undefined);
  }, [call, clear]);

  const passwordChanged = useCallback(() => setAccount((a) => (a ? { ...a, must_change_password: false } : a)), []);

  // Restore after a page reload (same tab only).
  useEffect(() => {
    const saved = store()?.getItem(STORAGE_KEY);
    if (!saved) {
      setReady(true);
      return;
    }
    call<AdminAccount>(saved, '/v1/admin/auth/session')
      .then((a) => {
        tokenRef.current = saved;
        setAccount({ email: a.email, must_change_password: a.must_change_password });
      })
      .catch(() => store()?.removeItem(STORAGE_KEY))
      .finally(() => setReady(true));
  }, [call]);

  // Idle sign-out: any click, key press or scroll counts as activity.
  useEffect(() => {
    if (!account || typeof window === 'undefined') return;
    const touch = () => {
      lastActivity.current = Date.now();
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const id = setInterval(() => {
      if (Date.now() - lastActivity.current > IDLE_MS) {
        void signOut(`Signed out after ${ADMIN_SESSION_IDLE_MINUTES} minutes without activity.`);
      }
    }, 30_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, touch));
      clearInterval(id);
    };
  }, [account, signOut]);

  const value = useMemo<AdminState>(
    () => ({ ready, account, notice, signIn, signOut, passwordChanged, adminFetch, can: (scope: string) => (ADMIN_USER_SCOPES as readonly string[]).includes(scope) }),
    [ready, account, notice, signIn, signOut, passwordChanged, adminFetch],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAdmin(): AdminState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAdmin outside AdminProvider');
  return v;
}

/** Plain-language message for an API error, so nobody has to read error codes. */
export function adminError(e: unknown): string {
  if (!(e instanceof ApiRequestError)) return 'Something went wrong. Please try again.';
  if (e.code === 'network_error') return 'The server cannot be reached. Check the connection and try again.';
  if (e.code === 'account_locked') return e.message;
  if (e.code === 'rate_limited' || e.status === 429) return 'Too many attempts. Please wait a minute.';
  if (e.status === 401) return e.message || 'Please sign in again.';
  if (e.status === 403) return e.message || 'Not allowed.';
  if (e.status === 404) return 'Not found. It may have been deleted.';
  if (e.status === 409) return e.message || 'This already exists.';
  return e.message || 'Something went wrong. Please try again.';
}
