import { useEffect, useState } from 'react';
import type { Snapshot } from '../../shared/types';

/** The latest snapshot from the main process, or null before the first one. */
export function useSnapshot(): Snapshot | null {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  useEffect(() => {
    let current = true;
    const unsubscribe = window.lucid.onState((next) => {
      current = false;
      setSnapshot(next);
    });
    void window.lucid.getState().then((first) => {
      if (current) setSnapshot(first);
    });
    return () => {
      current = false;
      unsubscribe();
    };
  }, []);
  return snapshot;
}
