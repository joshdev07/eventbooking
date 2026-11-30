/**
 * Response shapes of the guest API (mirror of packages/schema/openapi/openapi.yaml).
 * Kept by hand while the contract settles; to be replaced by generated types (npm run openapi:types).
 */
import type { Locale } from '@event-pass/schema/constants';

export interface ThemeDto {
  logo_url?: string;
  colors?: Partial<Record<'primary' | 'accent' | 'text' | 'surface' | 'line', string>>;
  texts?: Partial<Record<Locale, Record<string, string>>>;
}

export interface DayDto {
  event_day_id: string;
  day: string;
  label: string | null;
  capacity: number;
  free: number;
  open: boolean;
}

export interface RegistrationDto {
  id: string;
  event_day_id: string;
  day: string;
  party_size: number;
  status: 'confirmed' | 'cancelled';
  created_at: string;
}

export interface InviteDto {
  event: {
    slug: string;
    name: string;
    location_text: string | null;
    theme: ThemeDto;
    privacy_url: string | null;
    privacy_version: string | null;
    companions_max: number;
    registration_open: boolean;
    qr_released: boolean;
  };
  guest: {
    first_name: string | null;
    last_name: string | null;
    company: string | null;
    job_title: string | null;
    email: string;
    locale: Locale;
    preferred_day: string | null;
  };
  days: DayDto[];
  registration: RegistrationDto | null;
}
