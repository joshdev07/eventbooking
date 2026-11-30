import type { ScanResult } from '@event-pass/schema/constants';

/** Response of POST /v1/staff/scan and POST /v1/staff/checkins. */
export interface ScanResponse {
  result: ScanResult;
  color: 'green' | 'red';
  message?: string;
  checkin_id?: string;
  first_checkin_at?: string;
  valid_day?: string;
  guest?: { name: string; company: string | null };
  party_size?: number;
  day_counts?: { capacity: number; checked_in: number };
}

export interface Overview {
  event_day_id: string;
  day: string;
  capacity: number;
  registered_headcount: number;
  checked_in_headcount: number;
  free_places: number;
  last_checkin_at: string | null;
}

export interface GuestHit {
  registration_id: string;
  name: string;
  company: string | null;
  party_size: number;
  status: 'registered' | 'checked_in' | 'cancelled';
  checkin_id: string | null;
  checked_in_at: string | null;
}
