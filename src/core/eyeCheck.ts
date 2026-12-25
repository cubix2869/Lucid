import { config } from '../shared/config';
import { Calibrator, type CalibrationHint } from './calibration';
import { DrowsinessDetector } from './detector';
import type { FaceSample } from './types';

/**
 * - open: learning what the open eyes look like
 * - shut: waiting for the person to close them
 * - seen: Lucid noticed
 * - missed: Lucid has not noticed yet, and still looks
 */
export type EyeCheckStep = 'open' | 'shut' | 'seen' | 'missed';

/**
 * The camera test. Thick glasses, glare or poor light can hide shut eyes, so
 * people can find out whether Lucid sees theirs. It uses the same calibration
 * and detector as a session, and keeps nothing.
 */
export class EyeCheck {
  step: EyeCheckStep = 'open';
  hint: CalibrationHint = 'look-at-screen';
  private readonly calibrator = new Calibrator();
  private detector: DrowsinessDetector | null = null;
  private askedAt = 0;
  private shutSince: number | null = null;

  /** True if the step or the hint changed. */
  add(sample: FaceSample): boolean {
    const { step, hint } = this;
    if (this.detector) this.watch(this.detector, sample);
    else this.learn(sample);
    return step !== this.step || hint !== this.hint;
  }

  private learn(sample: FaceSample): void {
    const result = this.calibrator.add(sample);
    this.hint = this.calibrator.hint;
    if (!result?.ok) return;
    this.detector = new DrowsinessDetector(result.baseline);
    this.askedAt = sample.t;
    this.step = 'shut';
  }

  private watch(detector: DrowsinessDetector, sample: FaceSample): void {
    if (this.step === 'seen') return;
    const { closed } = detector.step(sample).reading;
    this.shutSince = closed ? (this.shutSince ?? sample.t) : null;
    if (this.shutSince !== null && sample.t - this.shutSince >= config.eyeCheck.shutMs) this.step = 'seen';
    else if (sample.t - this.askedAt >= config.eyeCheck.missedAfterMs) this.step = 'missed';
  }
}
