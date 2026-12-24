import { config } from '../shared/config';

/**
 * Counts active study time from a monotonic source.
 *
 * Time only accumulates while the clock runs and only in steps that were
 * actually ticked. Some platforms let the monotonic clock advance during
 * system sleep, so a long silence between ticks is discarded.
 */
export class ActiveClock {
  private accumulated = 0;
  private lastTick: number | null = null;

  get running(): boolean {
    return this.lastTick !== null;
  }

  start(now: number): void {
    this.lastTick ??= now;
  }

  stop(now: number): void {
    this.tick(now);
    this.lastTick = null;
  }

  /** Returns false if the gap since the last tick was too long to be study. */
  tick(now: number): boolean {
    if (this.lastTick === null) return true;
    const gap = now - this.lastTick;
    if (gap <= 0) return true;
    this.lastTick = now;
    if (gap > config.session.maxTickGapMs) return false;
    this.accumulated += gap;
    return true;
  }

  elapsed(now: number): number {
    if (this.lastTick === null) return this.accumulated;
    const gap = now - this.lastTick;
    return this.accumulated + (gap > 0 && gap <= config.session.maxTickGapMs ? gap : 0);
  }
}
