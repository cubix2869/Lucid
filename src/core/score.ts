import { config } from '../shared/config';
import { clamp } from './stats';

export type ScoreType = 'combined' | 'productivity' | 'alertness' | 'none';
export type CoverageIssue = 'camera-off' | 'limited-coverage' | 'short-observation';

export interface ScoreInput {
  activeMs: number;
  observedMs: number;
  flaggedMs: number;
  /** Self-rated progress from 0 to 100, or null if it was skipped. */
  productivity: number | null;
  /** Whether the camera watched any of the session. */
  cameraUsed: boolean;
}

export interface ScoreResult {
  type: ScoreType;
  /** Rounded for display, or null when there is nothing to score. */
  score: number | null;
  productivity: number | null;
  /** Unrounded estimate, or null when the evidence is insufficient. */
  alertness: number | null;
  /** Fraction of active study time included in the estimate. */
  coverage: number;
  /** Why alertness is missing. */
  issue: CoverageIssue | null;
}

export function computeScore(input: ScoreInput): ScoreResult {
  const { weights, minObservedMs, minCoverage } = config.score;
  const { activeMs, observedMs, flaggedMs, productivity, cameraUsed } = input;
  const coverage = activeMs > 0 ? clamp(observedMs / activeMs, 0, 1) : 0;

  let issue: CoverageIssue | null = null;
  if (!cameraUsed) issue = 'camera-off';
  else if (observedMs < minObservedMs) issue = 'short-observation';
  else if (coverage < minCoverage) issue = 'limited-coverage';

  const alertness = issue === null ? clamp(100 * (1 - flaggedMs / observedMs), 0, 100) : null;
  const base = { productivity, alertness, coverage, issue };
  if (productivity !== null && alertness !== null) {
    const score = Math.round(weights.productivity * productivity + weights.alertness * alertness);
    return { ...base, type: 'combined', score };
  }
  if (productivity !== null) return { ...base, type: 'productivity', score: Math.round(productivity) };
  if (alertness !== null) return { ...base, type: 'alertness', score: Math.round(alertness) };
  return { ...base, type: 'none', score: null };
}
