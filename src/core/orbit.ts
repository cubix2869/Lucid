import { config } from '../shared/config';

/**
 * Orbit: tap when the pearl crosses the arc. Pure and driven by the caller's
 * clock. Angles are degrees clockwise from the top.
 */

const o = config.orbit;

export type OrbitMode = 'moving' | 'still';
export type OrbitOutcome = 'hit' | 'miss' | 'timeout';

export interface OrbitRound {
  startAngle: number;
  targetCenter: number;
  targetWidth: number;
  revolutionMs: number;
  /** Still mode only: when the target fills. */
  fillAt: number;
}

export interface OrbitState {
  mode: OrbitMode;
  phase: 'ready' | 'round' | 'feedback' | 'done' | 'closed';
  phaseStart: number;
  index: number;
  rounds: OrbitRound[];
  outcomes: OrbitOutcome[];
  /** Where the pearl stopped in the last round. */
  stoppedAt: number;
}

export const wrap = (angle: number): number => ((angle % 360) + 360) % 360;

/** Shortest distance between two angles, from 0 to 180. */
export function angularDistance(a: number, b: number): number {
  const d = wrap(a - b);
  return d > 180 ? 360 - d : d;
}

export const isHit = (angle: number, center: number, width: number): boolean =>
  angularDistance(angle, center) <= width / 2 + o.hitMarginDeg;

/**
 * Places a target far enough ahead to react to, and near enough that the pearl
 * passes all of it well before the round's time limit.
 */
export function createRound(index: number, startAngle: number, random: () => number): OrbitRound {
  const { width, revolutionMs } = o.rounds[index]!;
  const minLead = (360 * o.minReactionMs) / revolutionMs + o.hitMarginDeg;
  const maxLead = 360 - width - o.hitMarginDeg - 20;
  const lead = minLead + (maxLead - minLead) * random();
  const [fillMin, fillMax] = o.stillDelayMs;
  return {
    startAngle: wrap(startAngle),
    targetCenter: wrap(startAngle + lead + width / 2),
    targetWidth: width,
    revolutionMs,
    fillAt: fillMin + (fillMax - fillMin) * random(),
  };
}

export function createOrbit(mode: OrbitMode, now: number, random: () => number): OrbitState {
  return {
    mode,
    phase: 'ready',
    phaseStart: now,
    index: 0,
    rounds: [createRound(0, random() * 360, random)],
    outcomes: [],
    stoppedAt: 0,
  };
}

export const currentRound = (s: OrbitState): OrbitRound => s.rounds[s.index]!;
export const hits = (s: OrbitState): number => s.outcomes.filter((x) => x === 'hit').length;

export function pearlAngle(s: OrbitState, now: number): number {
  const round = currentRound(s);
  if (s.phase === 'ready') return round.startAngle;
  if (s.phase !== 'round') return s.stoppedAt;
  const elapsed = Math.min(now - s.phaseStart, o.roundLimitMs);
  return wrap(round.startAngle + (360 * elapsed) / round.revolutionMs);
}

/** Still mode: whether the target is filled and a tap would count. */
export function targetFilled(s: OrbitState, now: number): boolean {
  if (s.mode !== 'still' || s.phase !== 'round') return false;
  const elapsed = now - s.phaseStart;
  const { fillAt } = currentRound(s);
  return elapsed >= fillAt && elapsed < fillAt + o.stillWindowMs;
}

function finishRound(s: OrbitState, outcome: OrbitOutcome, at: number): OrbitState {
  return {
    ...s,
    phase: 'feedback',
    phaseStart: at,
    outcomes: [...s.outcomes, outcome],
    stoppedAt: pearlAngle(s, at),
  };
}

/** Moves through phases as time passes. Handles any number of missed frames. */
export function advance(state: OrbitState, now: number, random: () => number): OrbitState {
  let s = state;
  for (;;) {
    const elapsed = now - s.phaseStart;
    if (s.phase === 'ready' && elapsed >= o.readyMs) {
      s = { ...s, phase: 'round', phaseStart: s.phaseStart + o.readyMs };
    } else if (s.phase === 'round') {
      const limit =
        s.mode === 'still' ? Math.min(currentRound(s).fillAt + o.stillWindowMs, o.roundLimitMs) : o.roundLimitMs;
      if (elapsed < limit) return s;
      s = finishRound(s, 'timeout', s.phaseStart + limit);
    } else if (s.phase === 'feedback' && elapsed >= o.feedbackMs) {
      const at = s.phaseStart + o.feedbackMs;
      if (s.index + 1 >= o.rounds.length) {
        s = { ...s, phase: 'done', phaseStart: at };
      } else {
        const index = s.index + 1;
        s = {
          ...s,
          phase: 'round',
          phaseStart: at,
          index,
          rounds: [...s.rounds, createRound(index, s.stoppedAt, random)],
        };
      }
    } else if (s.phase === 'done' && elapsed >= o.doneMs) {
      return { ...s, phase: 'closed', phaseStart: s.phaseStart + o.doneMs };
    } else {
      return s;
    }
  }
}

/** One deliberate input per round. Repeats and early double taps are ignored. */
export function tap(state: OrbitState, now: number, isRepeat = false): OrbitState {
  if (isRepeat || state.phase !== 'round') return state;
  const elapsed = now - state.phaseStart;
  if (elapsed < o.ignoreInputMs || elapsed >= o.roundLimitMs) return state;
  const round = currentRound(state);
  const hit =
    state.mode === 'still'
      ? targetFilled(state, now)
      : isHit(pearlAngle(state, now), round.targetCenter, round.targetWidth);
  return finishRound(state, hit ? 'hit' : 'miss', now);
}
