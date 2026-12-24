import type { PromptView, Snapshot } from '../../shared/types';
import { MoreIcon } from './icons';

const reasons: Record<PromptView['kind'], string> = {
  'long-closure': 'Your eyes stayed closed a little longer.',
  'repeated-closures': 'A few long blinks came close together.',
  'head-dip': 'A head dip and a long blink coincided.',
};

/** The one interruption that Lucid makes. */
export function PromptCard({ prompt }: { prompt: NonNullable<Snapshot['prompt']> }) {
  const { id, offer, kind } = prompt;
  const rest = offer === 'break';
  return (
    <section className="prompt" role="status" aria-label="Lucid">
      <div className="prompt-text">
        <h2>{rest ? 'Time for a real break?' : 'Quick reset?'}</h2>
        <p>{rest ? 'A few minutes away may help more.' : reasons[kind]}</p>
      </div>
      <button className="icon-button prompt-more" aria-label="More options" onClick={() => window.lucid.openPromptMenu(id)}>
        <MoreIcon />
      </button>
      <div className="prompt-actions">
        {!rest && (
          <button className="button primary small" onClick={() => window.lucid.send({ type: 'prompt-play', id })}>
            Play · 10 sec
          </button>
        )}
        <button
          className={`button small ${rest ? 'primary' : 'secondary'}`}
          onClick={() => window.lucid.send({ type: 'prompt-break', id })}
        >
          Take a break
        </button>
        <button className="button quiet small" onClick={() => window.lucid.send({ type: 'prompt-dismiss', id })}>
          Dismiss
        </button>
      </div>
    </section>
  );
}
