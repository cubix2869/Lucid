import { config } from '../shared/config';
import type { EvidenceRecord } from './detector';
import type { Episode, Interval } from './types';

export interface ObservationSummary {
  /** T: valid observed time across usable blocks. */
  observedMs: number;
  /** F: valid observed time in flagged usable blocks. */
  flaggedMs: number;
}

function mergeIntervals(intervals: readonly Interval[]): Interval[] {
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
 * How much of each window the merged intervals cover. The windows must come in
 * order, which keeps a day-long session with thousands of intervals cheap.
 */
function overlapInOrder(merged: readonly Interval[]): (start: number, end: number) => number {
  let first = 0;
  return (start, end) => {
    while (first < merged.length && merged[first]!.end <= start) first++;
    let sum = 0;
    for (let i = first; i < merged.length && merged[i]!.start < end; i++) {
      sum += Math.min(merged[i]!.end, end) - Math.max(merged[i]!.start, start);
    }
    return sum;
  };
}

/**
 * Whether the camera never really saw this person blink. Without that, open eyes
 * prove nothing. Dim light says nothing either way, because it blurs blinks and
 * still shows longer closures. A confirmed episode proves that shut eyes can be seen.
 */
export function blinksHidden({ episodes, blinks, litMs }: EvidenceRecord): boolean {
  const { perMinute, minMs } = config.score.blinks;
  if (episodes.some((e) => !e.invalidated)) return false;
  return litMs >= minMs && blinks < (perMinute * litMs) / 60_000;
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
  const seenIn = overlapInOrder(seen);
  const flaggedIn = overlapInOrder(flags);

  let observedMs = 0;
  let flaggedMs = 0;
  for (let start = 0; start < activeMs; start += blockMs) {
    const end = Math.min(start + blockMs, activeMs);
    const valid = seenIn(start, end);
    // The tolerance only absorbs floating point error at exactly 70%.
    const flagged = flaggedIn(start, end) > 0;
    if (valid + 1e-6 < blockCoverage * (end - start)) continue;
    observedMs += valid;
    if (flagged) flaggedMs += valid;
  }
  return { observedMs, flaggedMs };
}
