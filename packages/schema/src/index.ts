/**
 * zod schemas for request/response validation. Mirrors openapi/openapi.yaml,
 * which stays the source of truth; the contract test in CI checks they agree.
 */
import { z } from 'zod';
import {
  API_SCOPES,
  COMPANIONS_MAX_LIMIT,
  ERROR_CODES,
  LOCALES,
  PARTY_SIZE_MAX,
  REGISTRATION_STATUSES,
  SCAN_RESULTS,
  TOKEN_PATTERN,
} from './constants.js';

export * from './constants.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'expected #rrggbb');

export const ErrorBody = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES),
    message: z.string(),
    request_id: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ErrorBody = z.infer<typeof ErrorBody>;

export const Health = z.object({
  status: z.enum(['ok', 'degraded']),
  db: z.enum(['ok', 'error']),
  version: z.string(),
});
export type Health = z.infer<typeof Health>;

export const Token = z.string().regex(TOKEN_PATTERN);

/** Theme stored in events.theme (6.1). All fields optional; the app falls back to neutral placeholders. */
export const Theme = z
  .object({
    logo_url: z.string().url().optional(),
    colors: z
      .object({
        primary: hexColor,
        accent: hexColor,
        text: hexColor,
        surface: hexColor,
        line: hexColor,
      })
      .partial()
      .optional(),
    font: z.string().optional(),
    texts: z
      .object({
        de: z.record(z.string(), z.string()).optional(),
        en: z.record(z.string(), z.string()).optional(),
      })
      .optional(),
  })
  .strict();
export type Theme = z.infer<typeof Theme>;

/** App-wide look (colours, logo): the same on every screen, guest, door team and admin (decision D16). */
export const AppLook = Theme.pick({ logo_url: true, colors: true });
export type AppLook = z.infer<typeof AppLook>;

export const EventCreate = z.object({
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,62}$/),
  name: z.string().min(1),
  location_text: z.string().nullish(),
  timezone: z.string().default('Europe/Berlin'),
  theme: Theme.default({}),
  privacy_url: z.string().url().nullish(),
  privacy_version: z.string().nullish(),
  companions_max: z.number().int().min(0).max(COMPANIONS_MAX_LIMIT).default(0),
  max_days_per_guest: z.number().int().min(1).default(1),
  registration_open: z.boolean().default(true),
  qr_released_at: z.string().datetime({ offset: true }).nullish(),
  retention_delete_after: isoDate.nullish(),
});
export type EventCreate = z.infer<typeof EventCreate>;

export const EventDayUpsert = z.object({
  label: z.string().nullish(),
  capacity: z.number().int().min(0).default(200),
  registration_closed: z.boolean().default(false),
  doors_open: z.string().regex(/^\d{2}:\d{2}$/).nullish(),
  doors_close: z.string().regex(/^\d{2}:\d{2}$/).nullish(),
});
export type EventDayUpsert = z.infer<typeof EventDayUpsert>;

export const GuestImportRow = z.object({
  external_id: z.string().min(1).max(200).nullish(),
  email: z.string().email(),
  first_name: z.string().max(200).nullish(),
  last_name: z.string().max(200).nullish(),
  company: z.string().max(200).nullish(),
  job_title: z.string().max(200).nullish(),
  locale: z.enum(LOCALES).nullish(),
  segment: z.string().max(100).nullish(),
  preferred_day: isoDate.nullish(),
  /** Companions this guest may bring (0-3); empty = the event's companions_max. Capped by the event. */
  companions: z.coerce.number().int().min(0).max(COMPANIONS_MAX_LIMIT).nullish(),
});
export type GuestImportRow = z.infer<typeof GuestImportRow>;

export const GuestImportRequest = z.object({
  dry_run: z.boolean().default(false),
  guests: z.array(z.unknown()).max(20000),
});

export const RegistrationPut = z.object({
  event_day_id: z.string().uuid(),
  party_size: z.number().int().min(1).max(PARTY_SIZE_MAX),
  profile: z
    .object({
      first_name: z.string().max(200).nullish(),
      last_name: z.string().max(200).nullish(),
      company: z.string().max(200).nullish(),
      job_title: z.string().max(200).nullish(),
    })
    .default({}),
  consent: z.object({
    accepted: z.boolean(),
    privacy_version: z.string(),
  }),
  locale: z.enum(LOCALES).optional(),
});
export type RegistrationPut = z.infer<typeof RegistrationPut>;

export const CodeResolveRequest = z.object({
  /** Optional: the code alone is enough. Sent by older app builds; preferred if a code exists in several events. */
  event_slug: z.string().optional(),
  code: z.string().max(20),
});

export const StaffLoginRequest = z.object({
  event_slug: z.string(),
  pin: z.string().regex(/^\d{6,8}$/),
  device_label: z.string().max(100).optional(),
});

export const ScanRequest = z.object({
  event_day_id: z.string().uuid(),
  qr_text: z.string().max(500),
});

export const ScanResponse = z.object({
  result: z.enum(SCAN_RESULTS),
  color: z.enum(['green', 'red']),
  message: z.string().optional(),
  checkin_id: z.string().uuid().optional(),
  first_checkin_at: z.string().optional(),
  valid_day: isoDate.optional(),
  guest: z.object({ name: z.string(), company: z.string().nullable() }).optional(),
  party_size: z.number().int().optional(),
  day_counts: z.object({ capacity: z.number().int(), checked_in: z.number().int() }).optional(),
});
export type ScanResponse = z.infer<typeof ScanResponse>;

export const ApiScopeSchema = z.enum(API_SCOPES);
export const RegistrationStatusSchema = z.enum(REGISTRATION_STATUSES);
