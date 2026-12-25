import { describe, expect, it } from 'vitest';
import { formatClock, formatDuration, formatExact } from '../src/core/format';
import { parseCaptureEvent, parseCommand, parseHistoryRequest } from '../src/shared/validate';

describe('message validation', () => {
  it('keeps known fields only', () => {
    expect(parseCommand({ type: 'answer', productivity: 75, extra: 1 })).toEqual({ type: 'answer', productivity: 75 });
    expect(parseHistoryRequest({ type: 'delete', id: 'a' })).toEqual({ type: 'delete', id: 'a' });
  });
  it.each([
    { type: 'answer', productivity: 0 },
    { type: 'answer', productivity: null },
    { type: 'set-goal', goal: 'x'.repeat(100) },
    { type: 'set-sensitivity', value: 'quiet' },
    { type: 'set-sensitivity', value: 'standard' },
    { type: 'prompt-false-alarm', id: 0 },
  ])('accepts %j', (value) => expect(parseCommand(value)).toEqual(value));
  it.each([
    null,
    'start',
    [],
    {},
    { type: 'toString' },
    { type: '__proto__' },
    { type: 'answer', productivity: 81 },
    { type: 'answer' },
    { type: 'set-goal', goal: 'x'.repeat(101) },
    { type: 'set-cues', on: 1 },
    { type: 'set-sensitivity', value: 'loud' },
    { type: 'prompt-play', id: 0.5 },
    { type: 'prompt-play', id: -1 },
  ])('rejects %j', (value) => expect(parseCommand(value)).toBeNull());
});

describe('camera messages', () => {
  const sample = {
    t: 1,
    quality: 'ok',
    dim: false,
    ...Object.fromEntries(
      ['earLeft', 'earRight', 'blinkLeft', 'blinkRight', 'lookDown', 'pitch', 'yaw', 'faceHeight', 'centerX', 'centerY'].map((k) => [k, 0.5]),
    ),
  };
  it('accepts numbers and drops anything else', () => {
    expect(parseCaptureEvent({ type: 'sample', sample: { ...sample, frame: 'x' }, inferenceMs: 3 })).toEqual({
      type: 'sample',
      sample,
      inferenceMs: 3,
    });
    expect(parseCaptureEvent({ type: 'sample', sample: { ...sample, pitch: '4' }, inferenceMs: 3 })).toBeNull();
    expect(parseCaptureEvent({ type: 'sample', sample: { ...sample, t: NaN }, inferenceMs: 3 })).toBeNull();
    expect(parseCaptureEvent({ type: 'sample', sample: { ...sample, dim: 1 }, inferenceMs: 3 })).toBeNull();
    expect(parseCaptureEvent({ type: 'failed', error: 'other' })).toBeNull();
  });
});

describe('time labels', () => {
  it('switches to hours at one hour', () => {
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(3_599_999)).toBe('59:59');
    expect(formatClock(3_600_000)).toBe('1:00:00');
  });
  it('keeps seconds in the working', () => {
    expect([270_000, 180_000, 45_000, 0].map(formatExact)).toEqual(['4 min 30 sec', '3 min', '45 sec', '0 sec']);
    expect([3_600_000, 3_723_000, 33_000_000].map(formatExact)).toEqual(['1 h', '1 h 2 min 3 sec', '9 h 10 min']);
  });
  it('names durations', () => {
    expect([40_000, 3_000_000, 3_600_000, 3_900_000].map(formatDuration)).toEqual(['40 sec', '50 min', '1 h', '1 h 5 min']);
  });
});
