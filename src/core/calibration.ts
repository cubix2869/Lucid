import { config } from '../shared/config';
import { median, percentile } from './stats';
import type { Baseline, FaceSample } from './types';

export type CalibrationHint =
  | 'look-at-screen'
  | 'no-face'
  | 'poor-light'
  | 'turn-to-screen'
  | 'move-closer'
  | 'open-eyes';

export type CalibrationResult =
  | { ok: true; baseline: Baseline }
  | { ok: false; reason: 'eyes' | 'movement' | 'samples' };

const c = config.calibration;

/** Which problem, if any, makes a frame unusable for a baseline. */
export function calibrationHint(s: FaceSample): CalibrationHint {
  if (s.quality === 'poor-light') return 'poor-light';
  if (s.quality !== 'ok') return 'no-face';
  if (s.faceHeight < config.quality.minFaceHeightPx) return 'move-closer';
  if (Math.abs(s.yaw) > c.maxYaw || Math.abs(s.pitch) > c.maxPitch) return 'turn-to-screen';
  return 'look-at-screen';
}

/**
 * Derives the session baseline. Blinks are discarded first, so one or two
 * during calibration cannot drag the open-eye ratio down.
 */
export function computeBaseline(samples: readonly FaceSample[]): CalibrationResult {
  if (samples.length < c.minSamples) return { ok: false, reason: 'samples' };

  const openEye = (values: number[]): { ear: number; spread: number } => {
    const high = percentile(values, 0.9);
    const open = values.filter((v) => v > high * 0.75);
    const ear = median(open);
    return { ear, spread: (percentile(open, 0.9) - percentile(open, 0.1)) / ear };
  };
  const left = openEye(samples.map((s) => s.earLeft));
  const right = openEye(samples.map((s) => s.earRight));
  const blink = median(samples.map((s) => (s.blinkLeft + s.blinkRight) / 2));

  const plausible = [left, right].every(
    (e) => e.ear >= c.minEar && e.ear <= c.maxEar && e.spread <= c.maxEarSpread,
  );
  const asymmetry = Math.max(left.ear, right.ear) / Math.min(left.ear, right.ear);
  if (!plausible || asymmetry > c.maxEyeAsymmetry || blink > c.maxMedianBlinkScore) {
    return { ok: false, reason: 'eyes' };
  }

  const pitches = samples.map((s) => s.pitch);
  if (percentile(pitches, 0.95) - percentile(pitches, 0.05) > c.maxPitchRange) {
    return { ok: false, reason: 'movement' };
  }
  const mid = (pick: (s: FaceSample) => number): number => median(samples.map(pick));
  return {
    ok: true,
    baseline: {
      earLeft: left.ear,
      earRight: right.ear,
      pitch: mid((s) => s.pitch),
      yaw: mid((s) => s.yaw),
      faceHeight: mid((s) => s.faceHeight),
      centerX: mid((s) => s.centerX),
      centerY: mid((s) => s.centerY),
    },
  };
}

/** Collects usable frames. Progress moves only while a usable face is seen. */
export class Calibrator {
  private samples: FaceSample[] = [];
  private usableMs = 0;
  private lastUsable: number | null = null;
  private startedAt: number | null = null;
  hint: CalibrationHint = 'look-at-screen';

  get progress(): number {
    return Math.min(1, this.usableMs / c.targetMs);
  }

  /** True once 12 seconds have passed without enough usable frames. */
  stalled(now: number): boolean {
    return this.startedAt !== null && now - this.startedAt >= c.stallAfterMs && this.progress < 1;
  }

  begin(now: number): void {
    this.startedAt ??= now;
  }

  /** Returns a result once enough usable time has been collected. */
  add(sample: FaceSample): CalibrationResult | null {
    this.begin(sample.t);
    this.hint = calibrationHint(sample);
    if (this.hint !== 'look-at-screen') {
      this.lastUsable = null;
      return null;
    }
    if (this.lastUsable !== null) {
      const step = sample.t - this.lastUsable;
      if (step > 0 && step <= c.maxStepMs) this.usableMs += step;
    }
    this.lastUsable = sample.t;
    this.samples.push(sample);
    if (this.usableMs < c.targetMs || this.samples.length < c.minSamples) return null;

    const result = computeBaseline(this.samples);
    if (!result.ok) {
      // Start over rather than accept a doubtful baseline.
      this.samples = [];
      this.usableMs = 0;
      this.lastUsable = null;
      if (result.reason === 'eyes') this.hint = 'open-eyes';
      return null;
    }
    return result;
  }
}
