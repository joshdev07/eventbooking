/**
 * Offline ticket (briefing 3.4): after the first successful load the ticket is kept on the
 * device (secure storage on phones, localStorage on the web as best effort) and shown without network.
 */
import { getPref, setPref } from './prefs';

export interface TicketDto {
  qr_text: string;
  name: string;
  company: string | null;
  day: string;
  party_size: number;
}

interface Cached {
  invite: string; // first 8 chars of the invite token: tells tickets of different invitations apart
  ticket: TicketDto;
  event_name: string;
  saved_at: string;
}

const KEY = 'ticket';

export async function saveTicket(inviteToken: string, eventName: string, ticket: TicketDto): Promise<void> {
  const value: Cached = { invite: inviteToken.slice(0, 8), ticket, event_name: eventName, saved_at: new Date().toISOString() };
  await setPref(KEY, JSON.stringify(value)).catch(() => undefined);
}

export async function loadTicket(inviteToken: string): Promise<{ ticket: TicketDto; eventName: string } | null> {
  try {
    const raw = await getPref(KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Cached;
    if (c.invite !== inviteToken.slice(0, 8)) return null;
    return { ticket: c.ticket, eventName: c.event_name };
  } catch {
    return null;
  }
}

/** Day change or cancellation makes the old QR code invalid. */
export async function clearTicket(): Promise<void> {
  await setPref(KEY, null).catch(() => undefined);
}
