import { describe, expect, it } from 'vitest';
import { Calibrator, computeBaseline } from '../src/core/calibration';
import { closedPose, poseToSample, restingPose, simulatedBaseline, type Pose } from '../src/core/simulation';

const run = (pose: (i: number) => Partial<Pose>, count = 60, frameMs = 100) => {
  const c = new Calibrator();
  for (let i = 0; i < count; i++) {
    const result = c.add(poseToSample(i * frameMs, { ...restingPose, ...pose(i) }));
    if (result) return { c, result, at: i * frameMs };
  }
  return { c, result: null, at: count * frameMs };
};

describe('calibration', () => {
  it('takes about four seconds of usable frames', () => {
    const { result, at } = run(() => ({}));
    expect(result?.ok).toBe(true);
    expect(at).toBeGreaterThanOrEqual(4_000);
    expect(at).toBeLessThan(4_300);
  });

  it('is not dragged down by blinks', () => {
    const { result } = run((i) => (i % 15 < 3 ? closedPose : {}));
    expect(result?.ok && result.baseline.earLeft).toBeCloseTo(simulatedBaseline.earLeft, 2);
  });

  it('does not advance without a face, and stalls after 12 seconds', () => {
    const { c, result } = run(() => ({ quality: 'no-face' }), 130);
    expect(result).toBeNull();
    expect(c.progress).toBe(0);
    expect(c.hint).toBe('no-face');
    expect(c.stalled(11_900)).toBe(false);
    expect(c.stalled(12_100)).toBe(true);
  });

  it('never accepts closed or half-closed eyes as normal', () => {
    expect(run(() => closedPose, 100).result).toBeNull();
    expect(run(() => ({ left: 0.55, right: 0.55, blink: 0.6 }), 100).result).toBeNull();
  });

  it('rejects implausible geometry and too few samples', () => {
    const samples = Array.from({ length: 40 }, (_, i) => poseToSample(i * 100, restingPose));
    expect(computeBaseline(samples).ok).toBe(true);
    expect(computeBaseline(samples.slice(0, 5)).ok).toBe(false);
    expect(computeBaseline(samples.map((s) => ({ ...s, earLeft: 0.9 }))).ok).toBe(false);
    expect(computeBaseline(samples.map((s) => ({ ...s, earLeft: 0.15 }))).ok).toBe(false);
    expect(computeBaseline(samples.map((s, i) => ({ ...s, pitch: i }))).ok).toBe(false);
  });
});
