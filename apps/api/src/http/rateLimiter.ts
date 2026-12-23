import type { Clock } from '../clock';

export interface RateLimiter {
  /**
   * Records one call for the key and returns 0, or, when the key has used up its calls in the
   * rolling window, records nothing and returns the whole seconds until the next call is allowed.
   */
  hit(key: string): number;
  /** Takes back the latest call of the key, for one that turned out not to count. */
  release(key: string): void;
  /** Forgets the key. */
  clear(key: string): void;
}

/** When this many keys are held, those with no call left in the window are dropped. */
const SWEEP_AT = 10_000;

/** In-memory limit of `max` calls per key in a rolling window of `windowMs`. One per app instance. */
export function createRateLimiter(clock: Clock, max: number, windowMs: number): RateLimiter {
  const calls = new Map<string, number[]>();
  return {
    hit(key) {
      const now = clock.now().getTime();
      if (calls.size >= SWEEP_AT) {
        for (const [other, times] of calls) {
          if (times.every((at) => at <= now - windowMs)) calls.delete(other);
        }
      }
      const recent = (calls.get(key) ?? []).filter((at) => at > now - windowMs);
      calls.set(key, recent);
      if (recent.length >= max) return Math.ceil((recent[0] + windowMs - now) / 1000);
      recent.push(now);
      return 0;
    },
    release(key) {
      calls.get(key)?.pop();
    },
    clear(key) {
      calls.delete(key);
    },
  };
}
