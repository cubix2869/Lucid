import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { computeBaseline } from '../src/core/calibration';
import { DrowsinessDetector } from '../src/core/detector';
import type { Cue, FaceSample, Interval } from '../src/core/types';

/**
 * Numbers recorded from the bundled face model, watching a rendered head. In
 * each minute there are ordinary blinks, a look down with the eyes alone (25 to
 * 29.5 s), a look at notes with the head too (33 to 38 s, with two blinks), and
 * one real closure with the head tilted (50 to 52.6 s).
 */
function play(name: string) {
  const file = new URL(`./fixtures/${name}.json`, import.meta.url);
  const { columns, rows } = JSON.parse(readFileSync(file, 'utf8')) as { columns: string[]; rows: number[][] };
  const samples = rows.map(
    (row) => ({ quality: 'ok', ...Object.fromEntries(columns.map((c, i) => [c, row[i]])) }) as unknown as FaceSample,
  );
  const calibration = computeBaseline(samples.filter((s) => s.t < 4_000));
  if (!calibration.ok) throw new Error(calibration.reason);
  const detector = new DrowsinessDetector(calibration.baseline);
  const cues: Cue[] = [];
  for (const sample of samples) if (sample.t >= 4_000) cues.push(...detector.step(sample).cues);
  return { detector, cues: cues.filter((c) => c.level === 'standard') };
}

const covered = (list: readonly Interval[], start: number, end: number): number =>
  list.reduce((sum, i) => sum + Math.max(0, Math.min(i.end, end) - Math.max(i.start, start)), 0) / (end - start);

describe.each(['high-lids', 'low-lids'])('recorded signal, %s', (name) => {
  const { detector, cues } = play(name);

  it('notices only the real closure', () => {
    expect(cues).toHaveLength(1);
    expect(cues[0]!.kind).toBe('long-closure');
    expect(cues[0]!.t).toBeGreaterThan(51_500);
    expect(cues[0]!.t).toBeLessThan(53_000);
    expect(detector.episodes).toHaveLength(1);
  });

  it('counts a look at notes as observed where the eyes are clearly not shut', () => {
    expect(covered(detector.observed, 33_400, 37_700)).toBeGreaterThan(0.6);
  });
});
