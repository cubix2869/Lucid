import { describe, expect, it } from 'vitest';
import {
  advance,
  angularDistance,
  createOrbit,
  createRound,
  currentRound,
  hits,
  isHit,
  pearlAngle,
  tap,
  targetFilled,
  wrap,
  type OrbitState,
} from '../src/core/orbit';
import { config } from '../src/shared/config';

const o = config.orbit;
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

/** Plays each round with a tap decided by `aim`, in 16 ms frames. */
function play(state: OrbitState, random: () => number, aim: (s: OrbitState, now: number) => boolean) {
  let now = state.phaseStart;
  let s = state;
  while (s.phase !== 'closed' && now < 60_000) {
    s = advance(s, now, random);
    if (s.phase === 'round' && aim(s, now)) s = tap(s, now);
    now += 16;
  }
  return { s, now };
}

describe('angles', () => {
  it('measures the short way across zero', () => {
    expect(angularDistance(350, 10)).toBe(20);
    expect(angularDistance(10, 350)).toBe(20);
    expect(angularDistance(0, 180)).toBe(180);
    expect(wrap(-10)).toBe(350);
    expect(isHit(2, 340, 60)).toBe(true);
    expect(isHit(20, 340, 60)).toBe(false);
  });
});

describe('rounds', () => {
  it('always start outside a target that is reachable in time', () => {
    const random = seeded(7);
    for (let i = 0; i < 3_000; i++) {
      const round = createRound(i % 3, random() * 360, random);
      expect(isHit(round.startAngle, round.targetCenter, round.targetWidth)).toBe(false);
      const toCenter = (wrap(round.targetCenter - round.startAngle) / 360) * round.revolutionMs;
      const half = (round.targetWidth / 720) * round.revolutionMs;
      expect(toCenter - half).toBeGreaterThanOrEqual(o.minReactionMs - 1);
      expect(toCenter + half).toBeLessThan(o.roundLimitMs - 500);
    }
  });

  it('move the target every time', () => {
    const random = seeded(3);
    const { s } = play(createOrbit('moving', 0, random), random, () => false);
    const centers = s.rounds.map((r) => r.targetCenter);
    expect(new Set(centers).size).toBe(3);
  });
});

describe('a game', () => {
  it('scores three good taps in about ten seconds', () => {
    const random = seeded(11);
    const { s, now } = play(createOrbit('moving', 0, random), random, (g, t) => {
      const r = currentRound(g);
      return angularDistance(pearlAngle(g, t), r.targetCenter) < 5;
    });
    expect(hits(s)).toBe(3);
    expect(now).toBeGreaterThan(5_000);
    expect(now).toBeLessThan(12_500);
  });

  it('advances through timeouts without input, within the hard limits', () => {
    const random = seeded(5);
    const { s, now } = play(createOrbit('moving', 0, random), random, () => false);
    expect(s.outcomes).toEqual(['timeout', 'timeout', 'timeout']);
    expect(now).toBeLessThan(o.readyMs + 3 * (o.roundLimitMs + o.feedbackMs) + o.doneMs + 100);
  });

  it('takes one input per round and ignores repeats and double taps', () => {
    const random = seeded(2);
    let s = createOrbit('moving', 0, random);
    expect(tap(s, 100)).toBe(s); // The click that opened the game.
    s = advance(s, o.readyMs, random);
    expect(tap(s, o.readyMs + 50)).toBe(s);
    expect(tap(s, o.readyMs + 500, true)).toBe(s);
    s = tap(s, o.readyMs + 500);
    expect(s.outcomes).toEqual(['miss']);
    expect(tap(s, o.readyMs + 520)).toBe(s);
  });

  it('survives a long gap between frames', () => {
    const random = seeded(9);
    const s = advance(createOrbit('moving', 0, random), 1e7, random);
    expect(s.phase).toBe('closed');
    expect(s.outcomes).toHaveLength(3);
  });

  it('counts the edge of the pearl, but not more', () => {
    expect(isHit(30 + o.hitMarginDeg, 0, 60)).toBe(true);
    expect(isHit(30 + o.hitMarginDeg + 0.1, 0, 60)).toBe(false);
  });

  it('gives a still target its full time, then ends the round', () => {
    const random = seeded(6);
    const s = advance(createOrbit('still', 0, random), o.readyMs, random);
    const { fillAt } = currentRound(s);
    expect(fillAt).toBeGreaterThanOrEqual(o.stillDelayMs[0]);
    expect(fillAt).toBeLessThanOrEqual(o.stillDelayMs[1]);
    const at = (ms: number) => tap(s, s.phaseStart + ms).outcomes;
    expect(at(fillAt - 1)).toEqual(['miss']);
    expect(at(fillAt)).toEqual(['hit']);
    expect(at(fillAt + o.stillWindowMs - 1)).toEqual(['hit']);
    expect(advance(s, s.phaseStart + fillAt + o.stillWindowMs, random).outcomes).toEqual(['timeout']);
    expect(targetFilled(createOrbit('moving', 0, random), o.readyMs + fillAt)).toBe(false);
  });

  it('uses a still target when motion is reduced', () => {
    const random = seeded(4);
    const good = play(createOrbit('still', 0, random), random, targetFilled);
    expect(hits(good.s)).toBe(3);
    const early = play(createOrbit('still', 0, random), random, (g, t) => t - g.phaseStart > 300);
    expect(hits(early.s)).toBe(0);
  });
});
