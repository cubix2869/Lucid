import { useRef, useState } from 'react';
import { config } from '../../shared/config';

/** The optional goal, edited in place. Enter saves and Escape cancels. */
export function Goal({ goal }: { goal: string }) {
  const [editing, setEditing] = useState(false);
  const cancelled = useRef(false);
  /** The keyboard ended the editing, so give the focus back to the button. */
  const refocus = useRef(false);

  if (!editing) {
    return (
      <button
        ref={(button) => {
          if (button && refocus.current) button.focus();
          refocus.current = false;
        }}
        className="goal-button"
        dir="auto"
        data-empty={goal === ''}
        title={goal || undefined}
        onClick={() => setEditing(true)}
      >
        {goal || 'Add a goal'}
      </button>
    );
  }
  return (
    <input
      className="goal-input"
      dir="auto"
      aria-label="Session goal"
      placeholder="What are you working on?"
      autoFocus
      defaultValue={goal}
      maxLength={config.session.goalMaxLength}
      onFocus={(event) => event.target.select()}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') cancelled.current = true;
        if (event.key === 'Enter' || event.key === 'Escape') {
          // Without this, Enter would also press the button that takes the focus.
          event.preventDefault();
          refocus.current = true;
          event.currentTarget.blur();
        }
      }}
      onBlur={(event) => {
        if (!cancelled.current) window.lucid.send({ type: 'set-goal', goal: event.target.value });
        cancelled.current = false;
        setEditing(false);
      }}
    />
  );
}
