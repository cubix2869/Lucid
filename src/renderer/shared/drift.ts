import { useEffect, type RefObject } from 'react';

/**
 * Updates per second. The fastest point of the ring moves less than a quarter
 * of a pixel between two of them, so more would cost battery and show nothing.
 */
const RATE = 15;

/** A slow swing between -1 and 1. */
const swing = (seconds: number, period: number): number => -Math.cos((2 * Math.PI * seconds) / period);

/** Turns the ribbons and lets the glow swell and settle, slower than a breath. */
export function useDrift(
  on: boolean,
  near: RefObject<HTMLElement | null>,
  far: RefObject<HTMLElement | null>,
  glow: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (!on) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    let seconds = 0;
    let timer: number | undefined;
    const draw = (): void => {
      near.current!.style.transform = `rotate(${(0.5 + 5.5 * swing(seconds, 46)).toFixed(3)}deg)`;
      far.current!.style.transform = `rotate(${(-0.5 - 8.5 * swing(seconds, 62)).toFixed(3)}deg)`;
      glow.current!.style.opacity = (0.86 + 0.14 * swing(seconds, 14)).toFixed(3);
      seconds += 1 / RATE;
    };
    const update = (): void => {
      window.clearInterval(timer);
      timer = document.hidden || still.matches ? undefined : window.setInterval(draw, 1000 / RATE);
    };
    update();
    document.addEventListener('visibilitychange', update);
    still.addEventListener('change', update);
    const layers = [near.current!, far.current!, glow.current!];
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
      still.removeEventListener('change', update);
      for (const { style } of layers) style.transform = style.opacity = '';
    };
  }, [on, near, far, glow]);
}
