import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Snapshot } from '../../shared/types';

const onVisibility = (notify: () => void): (() => void) => {
  document.addEventListener('visibilitychange', notify);
  return () => document.removeEventListener('visibilitychange', notify);
};
/** False while the window is minimized, hidden or fully covered. */
export const useWindowVisible = (): boolean =>
  useSyncExternalStore(onVisibility, () => document.visibilityState === 'visible');

const onResize = (notify: () => void): (() => void) => {
  window.addEventListener('resize', notify);
  return () => window.removeEventListener('resize', notify);
};
/** The ring's diameter: about 370 px at the default size, less in small windows. */
export const useRingSize = (share = 0.54): number =>
  useSyncExternalStore(onResize, () => {
    const across = window.innerWidth * 0.7;
    const down = (window.innerHeight - 56) * share;
    return Math.round(Math.max(160, Math.min(410, across, down)));
  });

/** Active time, counted on from the last snapshot in whole-second steps. */
export function useActiveTime(snapshot: Snapshot): number {
  const { activeMs, clockRunning, simulation } = snapshot;
  const [elapsed, setElapsed] = useState(activeMs);
  useEffect(() => {
    setElapsed(activeMs);
    if (!clockRunning) return;
    if (simulation) {
      // Simulated time may run fast, so ask instead of counting.
      const timer = setInterval(() => void window.lucid.getState().then((s) => setElapsed(s.activeMs)), 200);
      return () => clearInterval(timer);
    }
    const received = performance.now();
    let timer = 0;
    const step = (): void => {
      const now = activeMs + performance.now() - received;
      setElapsed(now);
      timer = window.setTimeout(step, 1000 - (now % 1000) + 4);
    };
    step();
    return () => clearTimeout(timer);
  }, [snapshot, activeMs, clockRunning, simulation]);
  return elapsed;
}
