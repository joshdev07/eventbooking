/**
 * Registration form fields (briefing 6.2, OPEN-8). Adding a text field = one entry here,
 * one string key per language, one column + API field on the server.
 */
import type { StringKey } from '@/i18n/strings';

export type ProfileFieldKey = 'first_name' | 'last_name' | 'company' | 'job_title';

export interface ProfileField {
  key: ProfileFieldKey;
  label: StringKey;
  autoComplete?: 'given-name' | 'family-name' | 'organization' | 'organization-title';
  maxLength: number;
}

export const PROFILE_FIELDS: ProfileField[] = [
  { key: 'first_name', label: 'form.firstName', autoComplete: 'given-name', maxLength: 200 },
  { key: 'last_name', label: 'form.lastName', autoComplete: 'family-name', maxLength: 200 },
  { key: 'company', label: 'form.company', autoComplete: 'organization', maxLength: 200 },
  { key: 'job_title', label: 'form.jobTitle', autoComplete: 'organization-title', maxLength: 200 },
];
