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

  /** Returns how much time was discarded, which is normally none. */
  tick(now: number): number {
    if (this.lastTick === null) return 0;
    const gap = now - this.lastTick;
    if (gap <= 0) return 0;
    this.lastTick = now;
    if (gap > config.session.maxTickGapMs) return gap;
    this.accumulated += gap;
    return 0;
  }

  elapsed(now: number): number {
    if (this.lastTick === null) return this.accumulated;
    const gap = now - this.lastTick;
    return this.accumulated + (gap > 0 && gap <= config.session.maxTickGapMs ? gap : 0);
  }
}
