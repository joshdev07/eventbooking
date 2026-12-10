import type { components, operations } from '@event-pass/schema/api-types';

type Json<T> = T extends { content: { 'application/json': infer B } } ? B : never;

export type AdminMe = Json<operations['adminWhoAmI']['responses'][200]>;
export type AdminEventListItem = components['schemas']['AdminEventListItem'];
export type AdminEventSummary = components['schemas']['AdminEventSummary'];
export type AdminDay = AdminEventSummary['days'][number];
export type AdminGuestRow = components['schemas']['AdminGuestRow'];
export type AdminGuestPage = Json<operations['adminGuestList']['responses'][200]>;
export type AdminGuestLink = Json<operations['adminGuestLink']['responses'][200]>;
export type ImportReport = components['schemas']['ImportReport'];
