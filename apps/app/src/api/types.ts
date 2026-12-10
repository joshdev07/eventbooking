/**
 * API response types, generated from packages/schema/openapi/openapi.yaml (the source of truth,
 * briefing 4.1). Regenerate with `npm run openapi:types` after changing the OpenAPI file.
 */
import type { components } from '@event-pass/schema/api-types';

type Schemas = components['schemas'];

export type ThemeDto = Schemas['Theme'];
export type DayDto = Schemas['DayAvailability'];
export type RegistrationDto = Schemas['Registration'];
export type InviteDto = Schemas['Invite'] & { registration: RegistrationDto | null };
export type TicketDto = Schemas['Ticket'];
export type ScanResponseDto = Schemas['ScanResult'];
export type OverviewDto = Schemas['Overview'];
