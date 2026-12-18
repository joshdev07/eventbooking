/**
 * In-memory fixed-window rate limiter (6.4). One API instance per environment, so process
 * memory is enough; if the API is ever scaled out, move the counters to PostgreSQL or Redis.
 */
import type { FastifyRequest } from 'fastify';
import { ApiError } from './errors.js';

export interface LimitCheck {
  key: string;
  limit: number;
  windowMs: number;
}

/**
 * Limits for one sender. `req.ip` comes from X-Forwarded-For, which a caller can make up where the
 * host in front keeps incoming values (Render). CLIENT_IP_HEADER names a header that host always sets
 * itself; that address gets a second, 10x higher limit, because all web guests behind a proxy such
 * as Vercel share it. Made-up addresses are then capped instead of unlimited.
 */
export function senderLimits(req: FastifyRequest, name: string, limit: number, windowMs: number): LimitCheck[] {
  const checks: LimitCheck[] = [{ key: `${name}:${req.ip}`, limit, windowMs }];
  const header = req.server.config.clientIpHeader;
  const peer = header ? req.headers[header] : undefined;
  if (typeof peer === 'string' && peer) checks.push({ key: `${name}:peer:${peer.slice(0, 64)}`, limit: limit * 10, windowMs });
  return checks;
}

interface Window {
  count: number;
  resetAt: number;
}

export class RateLimiter {
  private windows = new Map<string, Window>();
  private lastSweep = 0;

  constructor(private readonly now: () => number = Date.now) {}

  /** Count one hit. Returns seconds to wait when the limit is exceeded, else 0. */
  hit(key: string, limit: number, windowMs: number): number {
    const now = this.now();
    this.sweep(now);
    let w = this.windows.get(key);
    if (!w || w.resetAt <= now) {
      w = { count: 0, resetAt: now + windowMs };
      this.windows.set(key, w);
    }
    w.count++;
    if (w.count > limit) return Math.max(1, Math.ceil((w.resetAt - now) / 1000));
    return 0;
  }

  /**
   * Throw 429 with Retry-After at the first limit that is exceeded. Put shared limits last: a request
   * refused by its sender's own limit does not count there, so one sender cannot use them up for all.
   */
  enforce(checks: LimitCheck[]): void {
    for (const c of checks) {
      const wait = this.hit(c.key, c.limit, c.windowMs);
      if (wait > 0) {
        throw new ApiError(429, 'rate_limited', 'Too many requests.', undefined, { 'Retry-After': String(wait) });
      }
    }
  }

  private sweep(now: number): void {
    if (now - this.lastSweep < 60_000) return;
    this.lastSweep = now;
    for (const [k, w] of this.windows) if (w.resetAt <= now) this.windows.delete(k);
  }
}
