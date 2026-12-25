import { describe, expect, it } from 'vitest';
import { summarizeBlocks } from '../src/core/blocks';
import { insight } from '../src/core/insight';
import { computeScore } from '../src/core/score';
import type { Episode, Interval } from '../src/core/types';

const min = 60_000;
const s = 1_000;
const episode = (id: number, ...intervals: [number, number][]): Episode => ({
  id,
  kind: 'long-closure',
  intervals: intervals.map(([start, end]) => ({ start, end })),
  invalidated: false,
});
const all = (activeMs: number): Interval[] => [{ start: 0, end: activeMs }];

describe('study score', () => {
  const example = { activeMs: 50 * min, observedMs: 45 * min, flaggedMs: 4.5 * min, cameraUsed: true };

  it('returns 81 for the worked example', () => {
    const r = computeScore({ ...example, productivity: 75 });
    expect(r).toMatchObject({ type: 'combined', score: 81, issue: null });
    expect(r.alertness).toBeCloseTo(90, 9);
    expect(r.coverage).toBeCloseTo(0.9, 9);
  });

  it('handles 0% and 100% progress', () => {
    expect(computeScore({ ...example, productivity: 0 }).score).toBe(36);
    expect(computeScore({ ...example, productivity: 100 }).score).toBe(96);
    expect(computeScore({ ...example, flaggedMs: 0, productivity: 100 }).score).toBe(100);
    expect(computeScore({ ...example, flaggedMs: 45 * min, productivity: 0 }).score).toBe(0);
  });

  it('never invents a missing half', () => {
    expect(computeScore({ ...example, productivity: null })).toMatchObject({ type: 'alertness', score: 90 });
    expect(computeScore({ ...example, cameraUsed: false, observedMs: 0, flaggedMs: 0, productivity: 75 })).toMatchObject({
      type: 'productivity',
      score: 75,
      alertness: null,
      issue: 'camera-off',
    });
    expect(
      computeScore({ activeMs: 0, observedMs: 0, flaggedMs: 0, cameraUsed: false, productivity: null }),
    ).toMatchObject({ type: 'none', score: null, coverage: 0 });
  });

  it('applies the evidence thresholds inclusively', () => {
    const at = (activeMs: number, observedMs: number) =>
      computeScore({ activeMs, observedMs, flaggedMs: 0, cameraUsed: true, productivity: 50 });
    expect(at(200 * s, 120 * s).issue).toBeNull();
    expect(at(120 * s, 119 * s).issue).toBe('short-observation');
    expect(at(1000 * s, 599 * s).issue).toBe('limited-coverage');
  });
});

describe('15-second blocks', () => {
  it('flags every block that an event touches, once', () => {
    const r = summarizeBlocks(60 * s, all(60 * s), [episode(1, [14 * s, 16 * s])]);
    expect(r).toEqual({ observedMs: 60 * s, flaggedMs: 30 * s });
  });

  it('merges overlapping cues', () => {
    const r = summarizeBlocks(60 * s, all(60 * s), [episode(1, [2 * s, 5 * s], [4 * s, 7 * s]), episode(2, [6 * s, 8 * s])]);
    expect(r.flaggedMs).toBe(15 * s);
  });

  it('takes cues in any order', () => {
    const r = summarizeBlocks(60 * s, all(60 * s), [episode(1, [50 * s, 52 * s], [5 * s, 7 * s]), episode(2, [1 * s, 3 * s])]);
    expect(r.flaggedMs).toBe(30 * s);
  });

  it('leaves an adjacent block alone when an event ends on the boundary', () => {
    expect(summarizeBlocks(30 * s, all(30 * s), [episode(1, [12 * s, 15 * s])]).flaggedMs).toBe(15 * s);
  });

  it('uses blocks at exactly 70% coverage and drops those below', () => {
    expect(summarizeBlocks(15 * s, [{ start: 0, end: 10.5 * s }], []).observedMs).toBe(10.5 * s);
    expect(summarizeBlocks(15 * s, [{ start: 0, end: 10.4 * s }], []).observedMs).toBe(0);
  });

  it('weights the last partial block by its own length', () => {
    expect(summarizeBlocks(20 * s, all(20 * s), [episode(1, [16 * s, 18 * s])])).toEqual({
      observedMs: 20 * s,
      flaggedMs: 5 * s,
    });
    expect(summarizeBlocks(20 * s, [{ start: 15 * s, end: 18.5 * s }], []).observedMs).toBe(3.5 * s);
  });

  it('counts unknown time as neither alert nor drowsy', () => {
    const r = summarizeBlocks(60 * s, [{ start: 0, end: 30 * s }], [episode(1, [1 * s, 3 * s], [40 * s, 45 * s])]);
    expect(r).toEqual({ observedMs: 30 * s, flaggedMs: 15 * s });
  });

  it('removes false alarms and survives an empty session', () => {
    const wrong = { ...episode(1, [2 * s, 5 * s]), invalidated: true };
    expect(summarizeBlocks(60 * s, all(60 * s), [wrong]).flaggedMs).toBe(0);
    expect(summarizeBlocks(0, [], [])).toEqual({ observedMs: 0, flaggedMs: 0 });
  });
});

describe('insight', () => {
  const score = computeScore({ activeMs: 50 * min, observedMs: 45 * min, flaggedMs: 0, productivity: 50, cameraUsed: true });
  it('mentions the last ten minutes only when the timing supports it', () => {
    expect(insight(50 * min, [5 * min, 42 * min, 45 * min], score)).toContain('Most long blinks');
    expect(insight(50 * min, [5 * min, 12 * min, 45 * min], score)).toBe('3 long-blink episodes were detected.');
    expect(insight(50 * min, [45 * min, 46 * min], score)).toBe('2 long-blink episodes were detected.');
    expect(insight(15 * min, [6 * min, 7 * min, 8 * min], score)).not.toContain('last 10');
  });
  it('says nothing about alertness without enough evidence', () => {
    const off = computeScore({ activeMs: min, observedMs: 0, flaggedMs: 0, productivity: 50, cameraUsed: false });
    expect(insight(min, [], off)).toBeNull();
  });
});
