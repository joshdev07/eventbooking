/** Team area API types, generated from the OpenAPI file (see src/api/types.ts). */
import type { operations } from '@event-pass/schema/api-types';
import type { OverviewDto, ScanResponseDto } from '@/api/types';

/** Response of POST /v1/staff/scan and POST /v1/staff/checkins. */
export type ScanResponse = ScanResponseDto;

export type Overview = OverviewDto;

type SearchResponse = operations['staffSearchGuests']['responses'][200]['content']['application/json'];
export type GuestHit = Required<NonNullable<SearchResponse['items']>[number]>;
export type GuestPage = Omit<SearchResponse, 'items'> & { items: GuestHit[] };

type EventsResponse = operations['staffListEvents']['responses'][200]['content']['application/json'];
/** Entry of GET /v1/staff/events (event picker before the PIN). */
export type StaffEventOption = EventsResponse['items'][number];
