import { expect, it } from 'vitest';
import type { Pose } from '../src/core/simulation';
import { closedPose, Harness } from './harness';

const test = () => new Harness().send({ type: 'test-camera', on: true }).cameraUp();
const step = (h: Harness) => h.snap.eyeCheck?.step;
/** What thick frames do to shut eyes: the lids look half open to the model. */
const hidden: Partial<Pose> = { left: 0.57, right: 0.57, blink: 0.42 };

it('learns the open eyes, asks for a closure and notices it', () => {
  const h = test();
  expect(step(h)).toBe('open');
  h.run(4_300);
  expect(step(h)).toBe('shut');
  h.run(1_500, {}).run(300, closedPose).run(500);
  expect(step(h)).toBe('shut');
  h.run(1_500, closedPose);
  expect(step(h)).toBe('seen');
  h.run(20_000);
  expect(step(h)).toBe('seen');
});

it('says so when shut eyes cannot be told apart, and keeps looking', () => {
  const h = test().run(4_300).run(2_000).run(3_000, hidden).run(5_000);
  expect(step(h)).toBe('missed');
  h.run(1_500, closedPose);
  expect(step(h)).toBe('seen');
});

it('explains what is in the way before it starts', () => {
  const h = test().run(3_000, null);
  expect(h.snap.eyeCheck).toEqual({ step: 'open', hint: 'look-at-screen' });
  h.run(500, { quality: 'poor-light' });
  expect(h.snap.eyeCheck?.hint).toBe('poor-light');
});

it('keeps nothing once the test closes', () => {
  const h = test().run(4_300);
  h.send({ type: 'test-camera', on: false });
  expect(h.snap).toMatchObject({ eyeCheck: null, summary: null, phase: 'idle' });
  h.send({ type: 'test-camera', on: true }).cameraUp().run(500);
  expect(step(h)).toBe('open');
  expect(h.records.size).toBe(0);
});
