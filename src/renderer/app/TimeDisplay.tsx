import { Fragment } from 'react';
import { formatClock } from '../../core/format';

/** Tabular figures, so the timer never shifts as it counts. */
export function TimeDisplay({ ms, size, dimmed }: { ms: number; size: number; dimmed: boolean }) {
  const text = formatClock(ms);
  // about 87 px in a 380 px ring. Hours need smaller digits to stay inside.
  const fontSize = size * (text.length > 5 ? 0.186 : 0.245);
  return (
    <div className="time" role="timer" aria-label={`${text} studied`} data-dimmed={dimmed} style={{ fontSize }}>
      <span aria-hidden="true">
        {text.split(':').map((part, i) => (
          <Fragment key={i}>
            {i > 0 && <span className="time-colon">:</span>}
            {part}
          </Fragment>
        ))}
      </span>
    </div>
  );
}
