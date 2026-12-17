/**
 * Fixed-window counter for failed login attempts, kept in process memory.
 *
 * Trade-off (documented in README "Known limitations"): state is per process and lost on
 * restart. With several app instances this would move to Postgres or Redis behind the
 * same interface.
 */
export interface RateLimiter {
  /** Seconds until the key may try again, or 0 if allowed. */
  retryAfter(key: string, now?: number): number;
  recordFailure(key: string, now?: number): void;
  reset(key: string): void;
}

interface Window {
  count: number;
  resetAt: number;
}

export function createFixedWindowLimiter(opts: { limit: number; windowMs: number }): RateLimiter {
  const windows = new Map<string, Window>();

  const current = (key: string, now: number): Window | undefined => {
    const w = windows.get(key);
    if (w && w.resetAt <= now) {
      windows.delete(key);
      return undefined;
    }
    return w;
  };

  return {
    retryAfter(key, now = Date.now()) {
      const w = current(key, now);
      if (!w || w.count < opts.limit) return 0;
      return Math.max(1, Math.ceil((w.resetAt - now) / 1000));
    },
    recordFailure(key, now = Date.now()) {
      const w = current(key, now);
      if (w) w.count += 1;
      else windows.set(key, { count: 1, resetAt: now + opts.windowMs });
      // Bound memory: drop expired windows occasionally.
      if (windows.size > 10_000) {
        for (const [k, v] of windows) if (v.resetAt <= now) windows.delete(k);
      }
    },
    reset(key) {
      windows.delete(key);
    },
  };
}
