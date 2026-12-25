import { describe, expect, it } from 'vitest';
import { PromptPolicy, type PolicyContext } from '../src/core/promptPolicy';
import type { Cue } from '../src/core/types';

const min = 60_000;
const cue = (over: Partial<Cue> = {}): Cue => ({ episodeId: 1, kind: 'long-closure', level: 'standard', t: 0, ...over });
const at = (activeMs: number, over: Partial<PolicyContext> = {}): PolicyContext => ({
  studying: true,
  promptOpen: false,
  activeMs,
  now: activeMs,
  sensitivity: 'standard',
  writing: false,
  ...over,
});
const showAt = (p: PromptPolicy, ms: number, over: Partial<PolicyContext> = {}) => {
  const d = p.evaluate(cue(), at(ms, over));
  if (d.show) p.shown(ms, over.now ?? ms);
  return d.show ? d.offer : d.reason;
};

describe('prompt policy', () => {
  it('waits out the opening minute', () => {
    const p = new PromptPolicy();
    expect(showAt(p, 59_999)).toBe('grace-period');
    expect(showAt(p, 60_000)).toBe('reset');
  });

  it('allows one prompt every 8 active minutes, counted from the last answer', () => {
    const p = new PromptPolicy();
    showAt(p, 2 * min);
    p.closed(2.2 * min);
    expect(showAt(p, 10.1 * min)).toBe('cooldown');
    expect(showAt(p, 10.2 * min)).toBe('reset');
  });

  it('measures the cooldown in active time, so a pause does not shorten it', () => {
    const p = new PromptPolicy();
    showAt(p, 2 * min);
    expect(showAt(p, 5 * min, { now: 60 * min })).toBe('cooldown');
  });

  it('allows three prompts in a rolling hour', () => {
    const p = new PromptPolicy();
    for (const m of [2, 11, 20]) expect(showAt(p, m * min)).toBe('reset');
    expect(showAt(p, 30 * min)).toBe('hourly-cap');
    expect(showAt(p, 61.9 * min)).toBe('hourly-cap');
    expect(showAt(p, 62.1 * min)).toBe('reset');
  });

  it('stays quiet for 15 active minutes after a false alarm', () => {
    const p = new PromptPolicy();
    showAt(p, 2 * min);
    p.falseAlarm(2 * min);
    p.closed(2 * min);
    expect(showAt(p, 11 * min)).toBe('false-alarm');
    expect(showAt(p, 17 * min)).toBe('reset');
  });

  it('respects mute, an open prompt and other states', () => {
    const p = new PromptPolicy();
    expect(showAt(p, 5 * min, { promptOpen: true })).toBe('prompt-open');
    expect(showAt(p, 5 * min, { studying: false })).toBe('not-studying');
    p.muted = true;
    expect(showAt(p, 5 * min)).toBe('muted');
  });

  it('uses only quiet cues in Quiet mode, with a 15 minute cooldown', () => {
    const p = new PromptPolicy();
    const quiet = { sensitivity: 'quiet' } as const;
    expect(p.evaluate(cue(), at(5 * min, quiet))).toEqual({ show: false, reason: 'sensitivity' });
    expect(p.evaluate(cue({ level: 'quiet' }), at(5 * min, quiet)).show).toBe(true);
    p.shown(5 * min, 5 * min);
    expect(p.evaluate(cue({ level: 'quiet' }), at(19 * min, quiet))).toEqual({ show: false, reason: 'cooldown' });
    expect(p.evaluate(cue({ level: 'quiet' }), at(20 * min, quiet)).show).toBe(true);
    expect(p.evaluate(cue({ kind: 'head-dip' }), at(60 * min, quiet)).show).toBe(false);
  });

  it('offers a real break after two resets', () => {
    const p = new PromptPolicy();
    expect(showAt(p, 2 * min)).toBe('reset');
    p.resetCompleted(2 * min);
    expect(showAt(p, 11 * min)).toBe('reset');
    p.resetCompleted(11 * min);
    expect(showAt(p, 20 * min)).toBe('break');
  });

  it('forgets resets from more than 45 active minutes ago', () => {
    const p = new PromptPolicy();
    p.resetCompleted(2 * min);
    p.resetCompleted(11 * min);
    expect(showAt(p, 47 * min)).toBe('break');
    expect(showAt(p, 56 * min)).toBe('reset');
  });

  it('shows a head dip only at the standard level, and not while writing', () => {
    const dip = cue({ kind: 'head-dip' });
    const p = new PromptPolicy();
    expect(p.evaluate(dip, at(5 * min)).show).toBe(true);
    expect(p.evaluate(dip, at(5 * min, { writing: true }))).toEqual({ show: false, reason: 'writing' });
    expect(p.evaluate(cue(), at(5 * min, { writing: true })).show).toBe(true);
    const quietDip = p.evaluate({ ...dip, level: 'quiet' }, at(5 * min, { sensitivity: 'quiet' }));
    expect(quietDip).toEqual({ show: false, reason: 'sensitivity' });
  });
});
