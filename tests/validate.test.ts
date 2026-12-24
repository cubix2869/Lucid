import { describe, expect, it } from 'vitest';
import { formatClock, formatDuration } from '../src/core/format';
import { parseCommand, parseHistoryRequest } from '../src/shared/validate';

describe('message validation', () => {
  it('keeps known fields only', () => {
    expect(parseCommand({ type: 'answer', productivity: 75, extra: 1 })).toEqual({ type: 'answer', productivity: 75 });
    expect(parseHistoryRequest({ type: 'delete', id: 'a' })).toEqual({ type: 'delete', id: 'a' });
  });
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
    { type: 'prompt-play', id: -1 },
  ])('rejects %j', (value) => expect(parseCommand(value)).toBeNull());
});

describe('time labels', () => {
  it('switches to hours at one hour', () => {
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(3_599_999)).toBe('59:59');
    expect(formatClock(3_600_000)).toBe('1:00:00');
  });
  it('names durations', () => {
    expect([40_000, 3_000_000, 3_600_000, 3_900_000].map(formatDuration)).toEqual(['40 sec', '50 min', '1 h', '1 h 5 min']);
  });
});
