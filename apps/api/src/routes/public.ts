/**
 * Guest endpoints (briefing 4.6). The invite token in the path is the credential.
 * Only the guest's own data is returned; other guests are never visible.
 */
import type { FastifyInstance } from 'fastify';
import { CodeResolveRequest } from '@event-pass/schema';
import { normalizeInviteCode } from '@event-pass/schema/constants';
import { ApiError } from '../lib/errors.js';
import { writeAudit } from '../lib/audit.js';
import { senderLimits } from '../lib/rateLimit.js';
import { getAppLook } from '../services/appLook.js';
import { getEventById, getEventBySlug } from '../services/events.js';
import {
  activeRegistration,
  cancelRegistration,
  companionsAllowed,
  dayAvailability,
  findGuestByToken,
  putRegistration,
  registrationView,
} from '../services/registrations.js';

type TokenParams = { invite_token: string };
const MINUTE = 60_000;

export async function publicRoutes(app: FastifyInstance): Promise<void> {
  const limits = app.config.rateLimits;

  // App-wide look (colours, logo): the same on every screen, guest, door team and admin (D16).
  app.get('/v1/public/theme', async (_req, reply) => {
    reply.header('Cache-Control', 'public, max-age=300');
    return { theme: await getAppLook(app.db) };
  });

  // Public look of an event (colours, logo, texts), so every screen can use it, not only the invitation.
  // Holds no personal data; unknown and malformed slugs get the same 404.
  app.get<{ Params: { event_slug: string } }>('/v1/public/events/:event_slug/theme', async (req, reply) => {
    const slug = req.params.event_slug;
    const event = /^[a-z0-9-]{1,80}$/.test(slug) ? await getEventBySlug(app.db, slug) : null;
    if (!event) throw new ApiError(404, 'not_found', 'Event not found.');
    reply.header('Cache-Control', 'public, max-age=300');
    return { slug: event.slug, name: event.name, theme: event.theme };
  });

  app.get<{ Params: TokenParams }>('/v1/public/invites/:invite_token', async (req, reply) => {
    const guest = await findGuestByToken(app.db, req.params.invite_token);
    const event = await getEventById(app.db, guest.event_id);
    if (!event) throw new ApiError(404, 'invalid_invite', 'This invitation link is not valid.');
    const [days, reg] = await Promise.all([dayAvailability(app.db, event), activeRegistration(app.db, guest.id)]);
    reply.header('Cache-Control', 'no-store');
    return {
      event: {
        slug: event.slug,
        name: event.name,
        location_text: event.location_text,
        theme: event.theme,
        privacy_url: event.privacy_url,
        privacy_version: event.privacy_version,
        // What this guest may book: their own value from the import, capped by the event.
        companions_max: companionsAllowed(guest, event.companions_max),
        registration_open: event.registration_open,
        qr_released: !!event.qr_released_at && event.qr_released_at.getTime() <= Date.now(),
      },
      guest: {
        first_name: guest.first_name,
        last_name: guest.last_name,
        company: guest.company,
        job_title: guest.job_title,
        email: guest.email,
        locale: guest.locale,
        preferred_day: guest.preferred_day,
      },
      days,
      registration: reg ? registrationView(reg) : null,
    };
  });

  app.post('/v1/public/code/resolve', async (req, reply) => {
    // Count every attempt (valid or not) so guessing is limited per IP and globally (6.4, T-06).
    // Global last: attempts refused by the sender's own limit must not block other guests.
    app.rateLimiter.enforce([
      ...senderLimits(req, 'code:ip', limits.codeResolvePerIpPerMinute, MINUTE),
      { key: 'code:global', limit: limits.codeResolveGlobalPerMinute, windowMs: MINUTE },
    ]);
    const body = CodeResolveRequest.parse(req.body);
    const code = normalizeInviteCode(body.code);
    const notValid = new ApiError(404, 'invalid_code', 'This code is not valid.');
    if (!code) throw notValid;
    // The code alone finds the guest, whatever event it belongs to: the app no longer has to know the
    // event (a build used to send one fixed slug, so codes of newer events were "not valid"). A slug,
    // if sent, wins when the same code exists in several events (codes are unique per event; new codes
    // are unique across events too); otherwise an ambiguous code is refused rather than guessed.
    const { rows } = await app.db.query<{ invite_token: string; id: string; slug: string }>(
      `SELECT g.id, g.invite_token, e.slug FROM guests g JOIN events e ON e.id = g.event_id
       WHERE g.invite_code = $1 AND g.deleted_at IS NULL`,
      [code],
    );
    const hit = rows.find((r) => body.event_slug && r.slug === body.event_slug) ?? (rows.length === 1 ? rows[0] : undefined);
    if (!hit) throw notValid;
    await writeAudit(app.db, { actorType: 'guest', actorId: hit.id, action: 'invite.code_resolved', objectType: 'guest', objectId: hit.id });
    reply.header('Cache-Control', 'no-store');
    return { invite_token: hit.invite_token };
  });

  app.put<{ Params: TokenParams }>('/v1/public/invites/:invite_token/registration', async (req, reply) => {
    app.rateLimiter.enforce([
      { key: `reg:${req.params.invite_token.slice(0, 64)}`, limit: limits.registrationPerTokenPerMinute, windowMs: MINUTE },
    ]);
    const result = await putRegistration(app.db, req.params.invite_token, req.body);
    reply.header('Cache-Control', 'no-store');
    return reply.code(result.created ? 201 : 200).send(registrationView(result.registration));
  });

  app.delete<{ Params: TokenParams }>('/v1/public/invites/:invite_token/registration', async (req, reply) => {
    app.rateLimiter.enforce([
      { key: `reg:${req.params.invite_token.slice(0, 64)}`, limit: limits.registrationPerTokenPerMinute, windowMs: MINUTE },
    ]);
    await cancelRegistration(app.db, req.params.invite_token);
    return reply.code(204).send();
  });

  app.get<{ Params: TokenParams }>('/v1/public/invites/:invite_token/ticket', async (req, reply) => {
    const guest = await findGuestByToken(app.db, req.params.invite_token);
    const event = await getEventById(app.db, guest.event_id);
    if (!event) throw new ApiError(404, 'invalid_invite', 'This invitation link is not valid.');
    const reg = await activeRegistration(app.db, guest.id);
    if (!reg) throw new ApiError(404, 'no_registration', 'There is no active registration.');
    if (!event.qr_released_at || event.qr_released_at.getTime() > Date.now()) {
      throw new ApiError(403, 'qr_not_released', 'The QR code has not been released yet.');
    }
    reply.header('Cache-Control', 'no-store');
    return {
      qr_text: `${app.config.appOrigin}/t/${reg.ticket_token}`,
      name: [guest.first_name, guest.last_name].filter(Boolean).join(' '),
      company: guest.company,
      day: reg.day,
      party_size: reg.party_size,
    };
  });
}
