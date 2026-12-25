import { formatDuration } from '../../core/format';
import type { SessionRecord } from '../../shared/types';
import { Rating } from './Rating';

/** The single question at the end of a session. */
export function Review({ record }: { record: SessionRecord }) {
  const hasGoal = record.goal !== '';
  const answer = (productivity: number | null): void => window.lucid.send({ type: 'answer', productivity });
  return (
    <div className="scene review">
      <p className="eyebrow">{formatDuration(record.activeMs)} studied</p>
      {hasGoal && <p className="review-goal" dir="auto">{record.goal}</p>}
      <h2 className="question">{hasGoal ? 'How much did you get done?' : 'How productive did this session feel?'}</h2>
      <Rating hasGoal={hasGoal} value={record.productivity} onChoose={answer} />
      <button className="button quiet" onClick={() => answer(record.productivity)}>
        {record.productivity === null ? 'Skip' : 'Keep my answer'}
      </button>
    </div>
  );
}
