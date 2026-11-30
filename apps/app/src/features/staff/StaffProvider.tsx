/**
 * Team area state (briefing 3.2): staff session (opaque bearer token, 12 h), chosen event day,
 * and the last check-in made on this device so it can be undone quickly.
 * The session lives in secure storage on phones (localStorage on the web) so a reload or app
 * restart at the door does not force a new PIN entry.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiRequestError, apiFetch } from '@/api/client';
import { getPref, setPref } from '@/lib/prefs';

export interface StaffDay {
  event_day_id: string;
  day: string;
  label: string | null;
  capacity: number;
}

export interface StaffSession {
  token: string;
  expires_at: string;
  event: { slug: string; name: string; location_text: string | null; timezone: string; today: string };
  days: StaffDay[];
}

export interface LastCheckin {
  checkin_id: string;
  name: string;
}

export type StaffFetch = <T>(path: string, init?: { method?: string; body?: unknown; text?: boolean }) => Promise<T>;

interface StaffCtx {
  ready: boolean;
  session: StaffSession | null;
  expired: boolean;
  dayId: string | null;
  setDayId: (id: string) => void;
  login: (session: StaffSession) => void;
  logout: () => Promise<void>;
  staffFetch: StaffFetch;
  lastCheckin: LastCheckin | null;
  setLastCheckin: (c: LastCheckin | null) => void;
}

const KEY = 'staff_session';
const Ctx = createContext<StaffCtx | null>(null);

/** Today's event day if there is one, else the first day (briefing 3.2: default today in the event timezone). */
export function defaultDayId(session: StaffSession): string | null {
  const today = session.days.find((d) => d.day === localToday(session.event.timezone));
  return today?.event_day_id ?? session.days[0]?.event_day_id ?? null;
}

export function localToday(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function StaffProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<StaffSession | null>(null);
  const [expired, setExpired] = useState(false);
  const [dayId, setDayId] = useState<string | null>(null);
  const [lastCheckin, setLastCheckin] = useState<LastCheckin | null>(null);

  useEffect(() => {
    getPref(KEY)
      .then((raw) => {
        if (!raw) return;
        const s = JSON.parse(raw) as StaffSession;
        if (new Date(s.expires_at).getTime() > Date.now()) {
          setSession(s);
          setDayId(defaultDayId(s));
        } else {
          void setPref(KEY, null);
        }
      })
      .catch(() => undefined)
      .finally(() => setReady(true));
  }, []);

  const clear = useCallback(async () => {
    setSession(null);
    setDayId(null);
    setLastCheckin(null);
    await setPref(KEY, null).catch(() => undefined);
  }, []);

  const login = useCallback((s: StaffSession) => {
    setSession(s);
    setExpired(false);
    setDayId(defaultDayId(s));
    void setPref(KEY, JSON.stringify(s)).catch(() => undefined);
  }, []);

  const staffFetch = useCallback<StaffFetch>(
    async (path, init) => {
      if (!session) throw new ApiRequestError(401, 'unauthorized', 'Not signed in');
      try {
        return await apiFetch(path, { ...init, headers: { Authorization: `Bearer ${session.token}` } });
      } catch (e) {
        // Session expired, PIN rotated or logged out elsewhere: back to the PIN screen.
        if (e instanceof ApiRequestError && e.status === 401) {
          setExpired(true);
          await clear();
        }
        throw e;
      }
    },
    [session, clear],
  );

  const logout = useCallback(async () => {
    try {
      await staffFetch('/v1/staff/logout', { method: 'POST' });
    } catch {
      /* the local session is dropped anyway */
    }
    setExpired(false);
    await clear();
  }, [staffFetch, clear]);

  const value = useMemo(
    () => ({ ready, session, expired, dayId, setDayId, login, logout, staffFetch, lastCheckin, setLastCheckin }),
    [ready, session, expired, dayId, login, logout, staffFetch, lastCheckin],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStaff(): StaffCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useStaff must be used inside StaffProvider');
  return c;
}
