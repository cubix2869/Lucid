import { config } from '../shared/config';
import type { Episode, Interval } from './types';

export interface ObservationSummary {
  /** T: valid observed time across usable blocks. */
  observedMs: number;
  /** F: valid observed time in flagged usable blocks. */
  flaggedMs: number;
}

export function mergeIntervals(intervals: readonly Interval[]): Interval[] {
  const sorted = intervals.filter((i) => i.end > i.start).sort((a, b) => a.start - b.start);
  const merged: Interval[] = [];
  for (const interval of sorted) {
    const last = merged[merged.length - 1];
    if (last && interval.start <= last.end) last.end = Math.max(last.end, interval.end);
    else merged.push({ ...interval });
  }
  return merged;
}

/**
 * Splits active time into 15-second blocks and totals the usable and flagged
 * ones. Times are in active-session milliseconds. Unknown time counts as
 * neither alert nor drowsy.
 */
export function summarizeBlocks(
  activeMs: number,
  observed: readonly Interval[],
  episodes: readonly Episode[],
): ObservationSummary {
  const { blockMs, blockCoverage } = config.score;
  const seen = mergeIntervals(observed);
  const flags = mergeIntervals(episodes.filter((e) => !e.invalidated).flatMap((e) => e.intervals));
  const overlap = (list: Interval[], start: number, end: number): number =>
    list.reduce((sum, i) => sum + Math.max(0, Math.min(i.end, end) - Math.max(i.start, start)), 0);

  let observedMs = 0;
  let flaggedMs = 0;
  for (let start = 0; start < activeMs; start += blockMs) {
    const end = Math.min(start + blockMs, activeMs);
    const valid = overlap(seen, start, end);
    // The tolerance only absorbs floating point error at exactly 70%.
    if (valid + 1e-6 < blockCoverage * (end - start)) continue;
    observedMs += valid;
    if (overlap(flags, start, end) > 0) flaggedMs += valid;
  }
  return { observedMs, flaggedMs };
}
