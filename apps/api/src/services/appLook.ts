/**
 * The app-wide look (colours, logo), the same on every screen: guest, door team and admin
 * (decision D16). Set with the CLI (theme:set --file); stored in app_settings, not in the code,
 * so the public repo holds no customer branding. Event themes keep only their texts.
 */
import { AppLook } from '@event-pass/schema';
import type { Queryable } from '../db.js';
import { writeAudit } from '../lib/audit.js';
import type { Actor } from './events.js';

const KEY = 'look';

export async function getAppLook(db: Queryable): Promise<AppLook> {
  const r = await db.query<{ value: unknown }>('SELECT value FROM app_settings WHERE key = $1', [KEY]);
  if (!r.rows[0]) return {};
  const parsed = AppLook.safeParse(r.rows[0].value);
  return parsed.success ? parsed.data : {};
}

export async function setAppLook(db: Queryable, look: AppLook, actor: Actor): Promise<void> {
  await db.query(
    `INSERT INTO app_settings (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [KEY, JSON.stringify(look)],
  );
  await writeAudit(db, { ...actor, action: 'app_look.set', objectType: 'app_settings', objectId: KEY });
}
