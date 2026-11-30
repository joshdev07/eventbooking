/**
 * In-memory fixed-window rate limiter (6.4). One API instance per environment, so process
 * memory is enough; if the API is ever scaled out, move the counters to PostgreSQL or Redis.
 */
import { ApiError } from './errors.js';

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

  /** Throw 429 with Retry-After when any of the given limits is exceeded. */
  enforce(checks: { key: string; limit: number; windowMs: number }[]): void {
    let wait = 0;
    for (const c of checks) wait = Math.max(wait, this.hit(c.key, c.limit, c.windowMs));
    if (wait > 0) {
      throw new ApiError(429, 'rate_limited', 'Too many requests.', undefined, { 'Retry-After': String(wait) });
    }
  }

  private sweep(now: number): void {
    if (now - this.lastSweep < 60_000) return;
    this.lastSweep = now;
    for (const [k, w] of this.windows) if (w.resetAt <= now) this.windows.delete(k);
  }
}
