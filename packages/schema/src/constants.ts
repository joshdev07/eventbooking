/**
 * Dependency-free constants shared by API and app.
 * The app imports only this entry point so that zod stays out of the guest bundle.
 */

export const API_VERSION = 'v1' as const;

export const LOCALES = ['de', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'de';

/** Crockford base32 alphabet used for invite and ticket tokens (128 bit -> 26 chars). */
export const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ' as const;
export const TOKEN_LENGTH = 26;
export const TOKEN_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;

/** Invite code alphabet: no 0/O/1/I/L. Shown as ABCD-EFGH, case insensitive. */
export const INVITE_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ' as const;
export const INVITE_CODE_LENGTH = 8;

export const API_KEY_PREFIX = 'ek_live_' as const;

export const API_SCOPES = [
  'events:write',
  'guests:read',
  'guests:write',
  'checkins:read',
  'exports:read',
  'links:read',
  'purge:write',
] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export const GUEST_SOURCES = ['csv', 'api', 'manual'] as const;
export type GuestSource = (typeof GUEST_SOURCES)[number];

export const REGISTRATION_STATUSES = ['confirmed', 'cancelled'] as const;
export type RegistrationStatus = (typeof REGISTRATION_STATUSES)[number];

export const CHECKIN_METHODS = ['qr', 'manual'] as const;
export type CheckinMethod = (typeof CHECKIN_METHODS)[number];

export const SCAN_RESULTS = [
  'ok',
  'already_checked_in',
  'wrong_day',
  'invalid',
  'cancelled',
  'day_full',
] as const;
export type ScanResult = (typeof SCAN_RESULTS)[number];

export const OUTBOX_TYPES = [
  'guest.created',
  'guest.updated',
  'registration.confirmed',
  'registration.cancelled',
  'checkin.created',
  'checkin.undone',
] as const;
export type OutboxType = (typeof OUTBOX_TYPES)[number];

export const AUDIT_ACTOR_TYPES = ['guest', 'staff', 'api_key', 'admin', 'system'] as const;
export type AuditActorType = (typeof AUDIT_ACTOR_TYPES)[number];

/** Error codes used in the { error: { code, message, request_id } } shape. */
export const ERROR_CODES = [
  'validation_failed',
  'unauthorized',
  'forbidden',
  'not_found',
  'invalid_invite',
  'invalid_code',
  'day_full',
  'registration_closed',
  'consent_required',
  'party_size_invalid',
  'qr_not_released',
  'no_registration',
  'pin_locked',
  'account_locked',
  'password_change_required',
  'rate_limited',
  'conflict',
  'internal_error',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/** Path segments shared by web routes, deep links and well-known files. */
export const ROUTES = {
  invite: '/i/', // /i/{invite_token}
  code: '/code',
  ticketPublic: '/t/', // /t/{ticket_token}  (harmless web page, NOT associated with the app)
  staff: '/staff',
} as const;

export const COMPANIONS_MAX_LIMIT = 3;
export const PARTY_SIZE_MAX = 4;

/** Guest fields a CSV import can fill; the admin maps the file's columns onto them on upload. */
export const GUEST_IMPORT_FIELDS = [
  'email', 'first_name', 'last_name', 'company', 'companions',
  'job_title', 'locale', 'segment', 'external_id', 'preferred_day',
] as const;
export type GuestImportField = (typeof GUEST_IMPORT_FIELDS)[number];

/** Rate limit defaults (6.4); configurable in the API. */
export const RATE_LIMITS = {
  codeResolvePerIpPerMinute: 10,
  codeResolveGlobalPerMinute: 200,
  registrationPerTokenPerMinute: 30,
  scanPerSessionPerSecond: 10,
  staffLoginMaxFailures: 5,
  staffLockMinutes: 15,
} as const;

export const STAFF_SESSION_HOURS = 12;

/** Admin portal sign-in (email + password). */
export const ADMIN_SESSION_PREFIX = 'eas_' as const;
/** Signed out after this long without any request. */
export const ADMIN_SESSION_IDLE_MINUTES = 60;
/** Signed out after this long in any case (sign in again once a working day). */
export const ADMIN_SESSION_MAX_HOURS = 12;
export const ADMIN_PASSWORD_MIN_LENGTH = 12;
export const ADMIN_LOGIN_MAX_FAILURES = 5;
export const ADMIN_LOCK_MINUTES = 15;
/** What a signed-in admin may do: everything except deleting data (purge stays CLI only). */
export const ADMIN_USER_SCOPES = ['events:write', 'guests:read', 'guests:write', 'checkins:read', 'exports:read', 'links:read'] as const;

/** Normalise user input like "abcd efgh" or "abcd-efgh" to "ABCDEFGH". Returns null if it cannot be a code. */
export function normalizeInviteCode(input: string): string | null {
  const cleaned = input.toUpperCase().replace(/[\s-]/g, '');
  if (cleaned.length !== INVITE_CODE_LENGTH) return null;
  for (const ch of cleaned) {
    if (!INVITE_CODE_ALPHABET.includes(ch)) return null;
  }
  return cleaned;
}

/**
 * Live formatting while the guest types: upper case, only letters and digits, at most 8 of them,
 * dash inserted after the 4th ("abcde" -> "ABCD-E"). Backspace works naturally because the
 * dash only appears once a 5th character exists. Characters outside the code alphabet (0, O, 1,
 * I, L) are kept so the guest sees what they typed; validation reports them on submit.
 */
export function formatInviteCodeInput(input: string): string {
  const raw = input.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, INVITE_CODE_LENGTH);
  return raw.length > 4 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
}

/** Format "ABCDEFGH" as "ABCD-EFGH" for display. */
export function formatInviteCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** Extract the ticket token from QR text `https://<APP_DOMAIN>/t/{ticket_token}` (last path segment). */
export function ticketTokenFromQrText(qrText: string): string | null {
  const trimmed = qrText.trim();
  const match = /\/t\/([0-9A-Za-z]+)\/?(?:[?#].*)?$/.exec(trimmed);
  const candidate = (match ? match[1] : trimmed)?.toUpperCase() ?? '';
  return TOKEN_PATTERN.test(candidate) ? candidate : null;
}
