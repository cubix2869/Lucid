import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { computeBaseline } from '../src/core/calibration';
import { DrowsinessDetector } from '../src/core/detector';
import type { Cue, FaceSample } from '../src/core/types';

/**
 * Numbers that the bundled face model gave for footage of two real people. Only
 * these numbers are kept here, not the footage or the landmarks.
 *
 * - looking-down: "head-pose-face-detection-male" from Intel's sample-videos
 *   (CC BY 4.0), scaled down so that the face is as small as at arm's length
 *   and more. After a blink the eyes rest on something below for six seconds.
 * - looking-down-glasses: the same person at full size, with dark frames drawn
 *   on. They look so far down that the frames cover the eyes.
 * - eyes-shut: a clip by Wolfgang Langer from Pexels, reordered so that it opens
 *   with open eyes. They are shut for five seconds, with the head tilted down.
 */
function play(name: string) {
  const file = new URL(`./fixtures/${name}.json`, import.meta.url);
  const { columns, rows } = JSON.parse(readFileSync(file, 'utf8')) as { columns: string[]; rows: number[][] };
  const samples = rows.map(
    (row) => ({ quality: 'ok', ...Object.fromEntries(columns.map((c, i) => [c, row[i]])) }) as unknown as FaceSample,
  );
  const calibration = computeBaseline(samples.filter((s) => s.t < 4_000));
  if (!calibration.ok) throw new Error(calibration.reason);
  const { baseline } = calibration;
  const detector = new DrowsinessDetector(baseline);
  const cues: Cue[] = [];
  let lidsLow = 0;
  for (const sample of samples) {
    if (sample.t < 4_000) continue;
    cues.push(...detector.step(sample).cues);
    if (sample.earLeft < 0.52 * baseline.earLeft && sample.earRight < 0.52 * baseline.earRight) lidsLow++;
  }
  return { detector, cues: cues.filter((c) => c.level === 'standard'), lidsLow };
}

it('stays silent while a real person looks down for six seconds', () => {
  const { detector, cues, lidsLow } = play('looking-down');
  // The lids alone would pass for shut, for about six seconds at 10 per second.
  expect(lidsLow).toBeGreaterThan(50);
  expect(cues).toEqual([]);
  expect(detector.episodes).toEqual([]);
});

it('does not take glasses that cover the eyes for shut eyes', () => {
  const { detector, cues, lidsLow } = play('looking-down-glasses');
  expect(lidsLow).toBeGreaterThan(20);
  expect(cues).toEqual([]);
  expect(detector.episodes).toEqual([]);
});

it('notices when a real person shuts their eyes', () => {
  const { detector, cues } = play('eyes-shut');
  expect(cues.map((c) => c.kind)).toEqual(['long-closure']);
  const [interval] = detector.episodes[0]!.intervals;
  // The head moves as the eyes shut, so the first half second is taken for a glance.
  expect(interval!.end - interval!.start).toBeGreaterThan(4_000);
});
