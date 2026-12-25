import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { formatDuration } from '../../core/format';
import { computeScore } from '../../core/score';
import type { HistoryRequest, SessionRecord } from '../../shared/types';
import { BackIcon, TrashIcon } from '../shared/icons';
import { scoreLabels } from './copy';
import { Rating } from './Rating';
import { Summary } from './Summary';

const dayLabel = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const dayWithYear = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const timeLabel = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

const formatDate = (at: number): string => {
  const date = new Date(at);
  return (date.getFullYear() === new Date().getFullYear() ? dayLabel : dayWithYear).format(date);
};

type Confirming = 'one' | 'all' | null;

export function History() {
  const [records, setRecords] = useState<SessionRecord[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [rating, setRating] = useState(false);
  const [confirming, setConfirming] = useState<Confirming>(null);
  /** The row to focus after going back to the list. */
  const returnTo = useRef<string | null>(null);
  const asked = useRef(false);
  const ask = (what: Confirming): void => {
    asked.current = true;
    setConfirming(what);
  };
  /** The button that asked gets the focus back when the answer is no. */
  const refocus = (button: HTMLButtonElement | null): void => {
    if (!button || !asked.current) return;
    asked.current = false;
    button.focus();
  };
  /** Escape takes back the question before it closes the sheet. */
  const keepOnEscape = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    setConfirming(null);
  };

  const request = useCallback(async (message: HistoryRequest) => {
    setRecords(await window.lucid.history(message));
  }, []);
  useEffect(() => void request({ type: 'list' }), [request]);
  // A session starts at its top, however far down the list its row was.
  const detail = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const body = detail.current?.closest('.sheet-body');
    if (body) body.scrollTop = 0;
  }, [selected]);
  if (!records) return null;

  const record = records.find((r) => r.id === selected);
  if (record) {
    const back = (): void => {
      returnTo.current = record.id;
      asked.current = false;
      setSelected(null);
      setRating(false);
      setConfirming(null);
    };
    return (
      <div ref={detail} className="history-detail">
        <div className="history-toolbar">
          <button className="button quiet small" autoFocus onClick={back}>
            <BackIcon />
            All sessions
          </button>
          {confirming === 'one' ? (
            <span className="confirm" role="alertdialog" aria-label="Delete this session?" onKeyDown={keepOnEscape}>
              Delete this session?
              <button
                className="button secondary small"
                autoFocus
                onClick={() => {
                  back();
                  void request({ type: 'delete', id: record.id });
                }}
              >
                Delete
              </button>
              <button className="button quiet small" onClick={() => setConfirming(null)}>
                Keep
              </button>
            </span>
          ) : (
            <button
              ref={refocus}
              className="icon-button"
              aria-label="Delete session"
              title="Delete session"
              onClick={() => ask('one')}
            >
              <TrashIcon />
            </button>
          )}
        </div>
        <p className="history-heading">
          {formatDate(record.startedAt)}, {timeLabel.format(record.startedAt)}
          {record.goal && <strong dir="auto">{record.goal}</strong>}
        </p>
        {rating ? (
          <div className="scene">
            <h2 className="question">{record.goal ? 'How much did you get done?' : 'How productive did this session feel?'}</h2>
            <Rating
              hasGoal={record.goal !== ''}
              value={record.productivity}
              onChoose={(productivity) => {
                setRating(false);
                void request({ type: 'rate', id: record.id, productivity });
              }}
            />
            <button className="button quiet" onClick={() => setRating(false)}>
              Cancel
            </button>
          </div>
        ) : (
          <Summary record={record} onEdit={() => setRating(true)} />
        )}
      </div>
    );
  }

  if (records.length === 0) {
    return (
      <div className="history-empty">
        <p>No sessions yet</p>
        <span>Finished sessions will appear here.</span>
      </div>
    );
  }
  return (
    <>
      <ul className="history-list">
        {records.map((r) => {
          const result = computeScore(r);
          return (
            <li key={r.id}>
              <button
                ref={(row) => {
                  if (!row || returnTo.current !== r.id) return;
                  returnTo.current = null;
                  row.focus();
                }}
                className="history-row"
                onClick={() => setSelected(r.id)}
              >
                <span className="history-date">
                  {formatDate(r.startedAt)}
                  <small>{timeLabel.format(r.startedAt)}</small>
                </span>
                <span className="history-goal">
                  <span dir="auto" data-empty={r.goal === ''}>{r.goal || 'No goal'}</span>
                  <small>{formatDuration(r.activeMs)}</small>
                </span>
                <span className="history-score">
                  {result.score ?? '–'}
                  <small>{scoreLabels[result.type]}</small>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <footer className="history-footer">
        {confirming === 'all' ? (
          <span className="confirm" role="alertdialog" aria-label="Clear all sessions?" onKeyDown={keepOnEscape}>
            Clear all {records.length === 1 ? 'history' : `${records.length} sessions`}? This can’t be undone.
            <button
              className="button secondary small"
              autoFocus
              onClick={() => {
                setConfirming(null);
                void request({ type: 'clear' });
              }}
            >
              Clear
            </button>
            <button className="button quiet small" onClick={() => setConfirming(null)}>
              Keep
            </button>
          </span>
        ) : (
          <button ref={refocus} className="button quiet small" onClick={() => ask('all')}>
            Clear history
          </button>
        )}
      </footer>
    </>
  );
}
