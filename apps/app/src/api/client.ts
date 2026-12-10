/**
 * Thin fetch wrapper for the REST API v1. Types will be generated from
 * packages/schema/openapi/openapi.yaml (npm run openapi:types) once the endpoints land in M1.
 */
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import type { ErrorCode } from '@event-pass/schema/constants';
import { resolveApiUrl } from './resolveApiUrl';

const CONFIGURED_API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000').replace(/\/$/, '');

export const API_URL = resolveApiUrl(CONFIGURED_API_URL, {
  dev: __DEV__,
  os: Platform.OS,
  hostUri: Constants.expoConfig?.hostUri,
});

/** Requests that hang (wrong address, dead Wi-Fi) end as a network error instead of spinning forever. */
const TIMEOUT_MS = 15_000;
export const EVENT_SLUG = process.env.EXPO_PUBLIC_EVENT_SLUG ?? 'open-house-2027';

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode | 'network_error',
    message: string,
  ) {
    super(message);
  }
}

export async function apiFetch<T>(
  path: string,
  init: {
    method?: string;
    body?: unknown;
    /** Sent as is instead of JSON (e.g. a CSV upload); set Content-Type in headers. */
    rawBody?: string;
    headers?: Record<string, string>;
    signal?: AbortSignal;
    text?: boolean;
  } = {},
): Promise<T> {
  let res: Response;
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), TIMEOUT_MS);
  init.signal?.addEventListener('abort', () => timeout.abort());
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
      body: init.rawBody ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
      signal: timeout.signal,
    });
  } catch {
    if (__DEV__) console.warn(`[api] request to ${API_URL}${path.replace(/\/(invites|i)\/[^/]+/, '/$1/:token')} failed`);
    throw new ApiRequestError(0, 'network_error', 'Network request failed');
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 204) return undefined as T;
  if (init.text && res.ok) return (await res.text()) as T;
  const data = (await res.json().catch(() => null)) as
    | (T & { error?: undefined })
    | { error: { code: ErrorCode; message: string } }
    | null;
  if (!res.ok) {
    const err = data && 'error' in data && data.error ? data.error : { code: 'internal_error' as const, message: res.statusText };
    throw new ApiRequestError(res.status, err.code, err.message);
  }
  return data as T;
}
