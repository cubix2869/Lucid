import { formatClock } from '../../core/format';

/**
 * Digits sit in cells of equal width, because DM Sans has no tabular figures.
 * The timer never shifts as it counts.
 */
export function TimeDisplay({ ms, size, dimmed }: { ms: number; size: number; dimmed: boolean }) {
  const text = formatClock(ms);
  // about 87 px in a 380 px ring. Hours need smaller digits to stay inside.
  const fontSize = size * (text.length > 5 ? 0.176 : 0.23);
  return (
    <div className="time" role="timer" aria-label={`${text} studied`} data-dimmed={dimmed} style={{ fontSize }}>
      {[...text].map((char, i) => (
        <span key={i} aria-hidden="true" className={char === ':' ? 'time-colon' : 'time-digit'}>
          {char}
        </span>
      ))}
    </div>
  );
}
