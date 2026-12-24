import { config } from '../shared/config';
import type { ScoreResult } from './score';

/** One factual sentence, or null when the evidence supports nothing useful. */
export function insight(activeMs: number, cueTimes: readonly number[], score: ScoreResult): string | null {
  const { minSessionMs, finalWindowMs, minEpisodes } = config.insight;
  const total = cueTimes.length;
  if (activeMs > minSessionMs && total >= minEpisodes) {
    const late = cueTimes.filter((t) => t >= activeMs - finalWindowMs).length;
    if (late > total / 2) {
      return late === total
        ? 'Every long blink happened in the last 10 minutes.'
        : 'Most long blinks happened in the last 10 minutes.';
    }
  }
  if (score.alertness === null) return null;
  if (total === 0) return 'No long blinks were detected while the camera could see you.';
  return total === 1 ? 'One long-blink episode was detected.' : `${total} long-blink episodes were detected.`;
}
