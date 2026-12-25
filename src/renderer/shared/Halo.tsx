import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useDrift } from './drift';
import { drawGlow, drawLitArc, drawRibbon, prepareCanvas } from './ribbon';

/** Room around the ring for its glow, as a multiple of the ring's diameter. */
const BLEED = 1.32;

interface HaloProps {
  /** Diameter of the ring in CSS pixels. */
  size: number;
  /** quiet dims the ring behind an arc, a game or a paused timer. */
  tone?: 'full' | 'quiet';
  /** Slow breathing. Off for the game and for scores. */
  breathing?: boolean;
  /** Lights this fraction of the ring, clockwise from the top. */
  fraction?: number | null;
  /** Sweep the lit part in once, when it first appears. */
  reveal?: boolean;
  children?: ReactNode;
}

function usePixelRatio(): number {
  const [ratio, setRatio] = useState(window.devicePixelRatio);
  useEffect(() => {
    const query = window.matchMedia(`(resolution: ${ratio}dppx)`);
    const update = (): void => setRatio(window.devicePixelRatio);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [ratio]);
  return ratio;
}

export function Halo({ size, tone = 'full', breathing = true, fraction = null, reveal = false, children }: HaloProps) {
  const glow = useRef<HTMLCanvasElement>(null);
  const near = useRef<HTMLCanvasElement>(null);
  const far = useRef<HTMLCanvasElement>(null);
  const swell = useRef<HTMLDivElement>(null);
  const lit = useRef<HTMLCanvasElement>(null);
  const ratio = usePixelRatio();
  const box = Math.round(size * BLEED);

  // The ribbon is painted once per size. After that, only finished layers move.
  useDrift(breathing, near, far, swell);
  useLayoutEffect(() => {
    const center = box / 2;
    const radius = size / 2;
    drawGlow(prepareCanvas(glow.current!, box), center, radius, size * 0.055, 0.34);
    drawRibbon(prepareCanvas(near.current!, box), center, {
      radius,
      spread: size * 0.034,
      strands: 26,
      seed: 0.6,
      twists: 3,
      opacity: 0.44,
      lineWidth: 0.8,
    });
    drawRibbon(prepareCanvas(far.current!, box), center, {
      radius: radius * 1.004,
      spread: size * 0.052,
      strands: 9,
      seed: 3.9,
      twists: 2,
      opacity: 0.2,
      lineWidth: 0.7,
    });
  }, [size, box, ratio]);

  const hasArc = fraction !== null && fraction > 0;
  useLayoutEffect(() => {
    if (!hasArc || !lit.current) return;
    const arc = { from: 0, to: Math.min(1, fraction) * 360 };
    const radius = size / 2;
    drawLitArc(lit.current, box, arc, { radius, width: size * 0.04, opacity: 0.6 }, {
      radius,
      spread: size * 0.03,
      strands: 30,
      seed: 0.6,
      twists: 3,
      opacity: 0.62,
      lineWidth: 1.1,
    });
  }, [size, box, ratio, hasArc, fraction]);

  const layer = { width: box, height: box };
  return (
    <div className="halo" data-tone={tone} data-reveal={reveal} style={{ width: size, height: size }}>
      <div className="halo-light" aria-hidden="true" style={{ ...layer, margin: (size - box) / 2 }}>
        <div ref={swell}>
          <canvas ref={glow} className="halo-glow" style={layer} />
        </div>
        <canvas ref={far} className="halo-far" style={layer} />
        <canvas ref={near} className="halo-near" style={layer} />
        {hasArc && <canvas ref={lit} className="halo-lit" data-reveal={reveal} style={layer} />}
      </div>
      <div className="halo-content">{children}</div>
    </div>
  );
}
