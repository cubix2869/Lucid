import { useEffect, useId, useRef, useState } from 'react';
import { formatDuration, formatExact } from '../../core/format';
import { insight } from '../../core/insight';
import { computeScore, type ScoreResult } from '../../core/score';
import { config } from '../../shared/config';
import type { SessionRecord } from '../../shared/types';
import { Halo } from '../shared/Halo';
import { issueText, scoreLabels } from './copy';
import { useRingSize } from './hooks';

interface SummaryProps {
  record: SessionRecord;
  /** The session was not written to History. */
  unsaved?: boolean;
  /** It should have been, but the disk refused. */
  failed?: boolean;
  /** Sweep the arc in once. Off when revisiting from History. */
  reveal?: boolean;
  onEdit(): void;
  onDone?(): void;
}

/** The score, understood in five seconds. The working is one tap away. */
export function Summary({ record, unsaved = false, failed = false, reveal = false, onEdit, onDone }: SummaryProps) {
  const ring = useRingSize(!onDone ? 0.36 : window.innerHeight < 680 ? 0.33 : 0.41);
  const [open, setOpen] = useState(false);
  const details = useId();
  const done = useRef<HTMLButtonElement>(null);
  useEffect(() => done.current?.focus({ preventScroll: true }), []);
  const result = computeScore(record);
  const { score, type, productivity, alertness } = result;
  const issue = issueText(result);
  const sentence = insight(record.activeMs, record.cueTimes, result);
  const resets = record.resets === 1 ? '1 reset' : `${record.resets} resets`;

  return (
    <div className="scene summary">
      {onDone && <p className="eyebrow">Session complete</p>}
      <Halo size={ring} tone="quiet" breathing={false} fraction={score === null ? null : score / 100} reveal={reveal}>
        {score === null ? (
          <p className="no-score">No score</p>
        ) : (
          <p className="score" role="img" aria-label={`${scoreLabels[type]}: ${score} out of 100`}>
            <span className="score-number" style={{ fontSize: ring * 0.36 }}>
              {score}
            </span>
            <span className="score-total">/ 100</span>
          </p>
        )}
      </Halo>
      {score !== null && <h2 className="score-label">{scoreLabels[type]}</h2>}
      <p className="facts">
        {formatDuration(record.activeMs)} studied{record.resets > 0 && ` · ${resets}`}
      </p>

      <dl className="parts">
        <div>
          <dt>Productivity</dt>
          <dd>
            {productivity}
            <button className="link" onClick={onEdit}>
              {productivity === null ? 'Add progress' : 'Edit'}
            </button>
          </dd>
        </div>
        <div>
          <dt>Estimated alertness</dt>
          <dd>{alertness === null ? <span className="missing">{issue}</span> : Math.round(alertness)}</dd>
        </div>
      </dl>
      {sentence && <p className="insight">{sentence}</p>}
      {failed && (
        <p className="insight" role="alert">
          This session couldn’t be saved. Check that your disk has room.
        </p>
      )}
      {unsaved && (
        <p className="insight">
          {record.activeMs < config.session.minSavedMs
            ? 'Sessions under 10 seconds aren’t kept in History.'
            : 'This session isn’t in History.'}
        </p>
      )}

      <div className="button-row">
        {onDone && (
          <button ref={done} className="button primary" onClick={onDone}>
            Done
          </button>
        )}
        <button className="button quiet" aria-expanded={open} aria-controls={details} onClick={() => setOpen(!open)}>
          How it’s calculated
        </button>
      </div>
      <div id={details} className="working-area" hidden={!open}>
        {open && <Working record={record} result={result} />}
      </div>
    </div>
  );
}

const one = (value: number): string => (Math.round(value * 10) / 10).toString();

function Working({ record, result }: { record: SessionRecord; result: ScoreResult }) {
  const { weights, minCoverage, minObservedMs, blockMs } = config.score;
  const { productivity: p, alertness: a, coverage, score } = result;
  const seconds = blockMs / 1000;
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    void section.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, []);
  return (
    <section ref={section} className="working">
      <p className="formula">
        {p !== null && a !== null
          ? `${weights.productivity.toFixed(2)} × ${p} + ${weights.alertness.toFixed(2)} × ${one(a)} = ${score}`
          : p !== null
            ? `Productivity alone = ${score}`
            : a !== null
              ? `Estimated alertness alone = ${score}`
              : 'There is nothing to score yet.'}
      </p>
      <dl>
        <div>
          <dt>Active study time</dt>
          <dd>{formatExact(record.activeMs)}</dd>
        </div>
        <div>
          <dt>Usable camera time</dt>
          <dd>{formatExact(record.observedMs)}</dd>
        </div>
        <div>
          <dt>Camera coverage</dt>
          <dd>{Math.round(coverage * 100)}%</dd>
        </div>
        <div>
          <dt>Time in flagged blocks</dt>
          <dd>{formatExact(record.flaggedMs)}</dd>
        </div>
      </dl>
      <p>
        <strong>Productivity</strong> is your own answer. Lucid never guesses it from your screen, your typing or how
        still you sit.
      </p>
      <p>
        <strong>Estimated alertness</strong> is the share of usable camera time in {seconds}-second blocks without a
        detected cue. It needs at least {minObservedMs / 60_000} minutes of usable time and {minCoverage * 100}%
        coverage. Time when Lucid couldn’t see you or your eyes clearly is left out, and pauses and games never count.
      </p>
      <p>
        These weights are product choices, not clinical measurements. Looking alert doesn’t show that you were
        concentrating, and long blinks can have other causes.
      </p>
    </section>
  );
}
