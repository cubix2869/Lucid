import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  advance,
  createOrbit,
  currentRound,
  hits,
  pearlAngle,
  tap,
  targetFilled,
  type OrbitOutcome,
  type OrbitState,
} from '../../core/orbit';
import { config } from '../../shared/config';
import { Halo } from './Halo';
import { drawLitArc } from './ribbon';

const feedback: Record<OrbitOutcome, string> = { hit: 'Nice.', miss: 'Just missed.', timeout: 'That one got away.' };
const BLEED = 1.32;

interface OrbitGameProps {
  size: number;
  practice?: boolean;
  /** Called once, when the game closes itself or is skipped. */
  onFinish(completed: boolean): void;
}

export function OrbitGame({ size, practice = false, onFinish }: OrbitGameProps) {
  const reduced = useRef(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [game, setGame] = useState<OrbitState>(() =>
    createOrbit(reduced.current ? 'still' : 'moving', performance.now(), Math.random),
  );
  const state = useRef(game);
  const [filled, setFilled] = useState(false);
  const pearl = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const finished = useRef(false);

  const finish = useCallback(
    (completed: boolean) => {
      if (finished.current) return;
      finished.current = true;
      onFinish(completed);
    },
    [onFinish],
  );

  const update = useCallback((next: OrbitState) => {
    if (next === state.current) return;
    state.current = next;
    setGame(next);
  }, []);

  useEffect(() => {
    let frame = 0;
    const draw = (): void => {
      const now = performance.now();
      update(advance(state.current, now, Math.random));
      const s = state.current;
      if (s.phase === 'closed') return finish(true);
      if (pearl.current) pearl.current.style.rotate = `${pearlAngle(s, now)}deg`;
      setFilled(targetFilled(s, now));
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [finish, update]);

  // Keys are heard only here, while the game has focus.
  useEffect(() => {
    // A closing dialog hands focus back a moment later, so take it after that.
    const focus = requestAnimationFrame(() => area.current?.focus());
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(false);
      } else if (event.key === ' ' && !(event.target instanceof Element && event.target.closest('.orbit button'))) {
        event.preventDefault();
        update(tap(state.current, performance.now(), event.repeat));
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      cancelAnimationFrame(focus);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [finish, update]);

  const still = game.mode === 'still';
  const done = game.phase === 'done' || game.phase === 'closed';
  const last = game.outcomes[game.outcomes.length - 1];
  const showing = game.phase === 'feedback' ? last : undefined;
  const instruction = still ? 'Tap when the arc fills.' : 'Tap when the dot reaches the arc.';
  const result = `${hits(game)} of ${config.orbit.rounds.length}`;

  return (
    <div
      ref={area}
      className="orbit"
      data-done={done}
      tabIndex={-1}
      role="application"
      aria-label={`Orbit. ${instruction} Press Space.`}
      onPointerDown={(event) => {
        if (event.button === 0 && !(event.target as Element).closest('button')) {
          update(tap(state.current, performance.now()));
        }
      }}
    >
      <p className="orbit-instruction">{instruction}</p>
      <Halo size={size} tone="quiet" breathing={false}>
        {!done && <Target key={game.index} game={game} size={size} filled={!still || filled || showing === 'hit'} outcome={showing} />}
        {!still && !done && (
          <div ref={pearl} className="orbit-arm" data-outcome={showing ?? ''}>
            <span className="orbit-pearl" />
          </div>
        )}
        <div className="orbit-message" aria-live="polite">
          {done ? (
            <>
              <strong>{result}</strong>
              <span>{practice ? 'Practice round' : 'Back to studying'}</span>
            </>
          ) : (
            showing && <span>{still && showing === 'miss' ? 'A little early.' : feedback[showing]}</span>
          )}
        </div>
      </Halo>
      <footer className="orbit-footer">
        <span className="orbit-dots" role="img" aria-label={`Round ${Math.min(game.index + 1, 3)} of 3`}>
          {config.orbit.rounds.map((_, i) => (
            <i key={i} data-state={game.outcomes[i] ?? (i === game.index && !done ? 'current' : 'next')} />
          ))}
        </span>
        <button className="button quiet small" onClick={() => finish(false)}>
          Skip
        </button>
      </footer>
    </div>
  );
}

interface TargetProps {
  game: OrbitState;
  size: number;
  filled: boolean;
  outcome: OrbitOutcome | undefined;
}

/** The arc to hit: a denser, brighter stretch of the same ribbon. */
function Target({ game, size, filled, outcome }: TargetProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = Math.round(size * BLEED);
  const { targetCenter, targetWidth } = currentRound(game);
  useLayoutEffect(() => {
    const arc = { from: targetCenter - targetWidth / 2, to: targetCenter + targetWidth / 2 };
    const radius = size / 2;
    drawLitArc(canvas.current!, box, arc, filled ? { radius, width: size * 0.045, opacity: 0.9 } : null, {
      radius,
      spread: size * (filled ? 0.035 : 0.05),
      strands: filled ? 30 : 2,
      seed: 0.6,
      twists: 3,
      opacity: filled ? 0.5 : 1,
      lineWidth: filled ? 1.2 : 2.4,
    });
  }, [box, size, targetCenter, targetWidth, filled]);
  return (
    <canvas
      ref={canvas}
      className="orbit-target"
      data-outcome={outcome ?? ''}
      style={{ width: box, height: box, margin: (size - box) / 2 }}
    />
  );
}
