import { useRef, useState } from 'react';
import { config } from '../../shared/config';

/** The optional goal, edited in place. Enter saves and Escape cancels. */
export function Goal({ goal }: { goal: string }) {
  const [editing, setEditing] = useState(false);
  const cancelled = useRef(false);

  if (!editing) {
    return (
      <button className="goal-button" data-empty={goal === ''} title={goal || undefined} onClick={() => setEditing(true)}>
        {goal || 'Add a goal'}
      </button>
    );
  }
  return (
    <input
      className="goal-input"
      aria-label="Session goal"
      placeholder="What are you working on?"
      autoFocus
      defaultValue={goal}
      maxLength={config.session.goalMaxLength}
      onFocus={(event) => event.target.select()}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') cancelled.current = true;
        if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
      }}
      onBlur={(event) => {
        if (!cancelled.current) window.lucid.send({ type: 'set-goal', goal: event.target.value });
        cancelled.current = false;
        setEditing(false);
      }}
    />
  );
}
