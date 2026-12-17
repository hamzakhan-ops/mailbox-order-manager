/**
 * Fixed-window counter for login attempts, kept in process memory.
 *
 * Trade-off (documented in README "Known limitations"): state is per process and lost on
 * restart. With several app instances this would move to Postgres or Redis behind the
 * same interface.
 */
export interface RateLimiter {
  /**
   * Check and reserve in one synchronous step: returns 0 and counts the attempt if the key is
   * under its limit, otherwise the seconds until it may try again (nothing is counted).
   *
   * Callers must acquire before their first `await`. A separate "check now, record the
   * failure after an async password compare" lets N parallel requests all pass the check
   * before any of them is counted.
   */
  tryAcquire(key: string, now?: number): number;
  /** Give back one reserved attempt (e.g. the attempt succeeded). */
  release(key: string): void;
  /** Forget the key entirely. */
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
    tryAcquire(key, now = Date.now()) {
      const w = current(key, now);
      if (w && w.count >= opts.limit) return Math.max(1, Math.ceil((w.resetAt - now) / 1000));
      if (w) w.count += 1;
      else windows.set(key, { count: 1, resetAt: now + opts.windowMs });
      // Bound memory: drop expired windows occasionally.
      if (windows.size > 10_000) {
        for (const [k, v] of windows) if (v.resetAt <= now) windows.delete(k);
      }
      return 0;
    },
    release(key) {
      const w = windows.get(key);
      if (!w) return;
      w.count -= 1;
      if (w.count <= 0) windows.delete(key);
    },
    reset(key) {
      windows.delete(key);
    },
  };
}
