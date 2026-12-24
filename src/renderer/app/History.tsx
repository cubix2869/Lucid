import { useCallback, useEffect, useState } from 'react';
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

  const request = useCallback(async (message: HistoryRequest) => {
    setRecords(await window.lucid.history(message));
  }, []);
  useEffect(() => void request({ type: 'list' }), [request]);
  if (!records) return null;

  const record = records.find((r) => r.id === selected);
  if (record) {
    const back = (): void => {
      setSelected(null);
      setRating(false);
      setConfirming(null);
    };
    return (
      <div className="history-detail">
        <div className="history-toolbar">
          <button className="button quiet small" onClick={back}>
            <BackIcon />
            All sessions
          </button>
          {confirming === 'one' ? (
            <span className="confirm" role="alertdialog" aria-label="Delete this session?">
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
            <button className="icon-button" aria-label="Delete session" title="Delete session" onClick={() => setConfirming('one')}>
              <TrashIcon />
            </button>
          )}
        </div>
        <p className="history-heading">
          {formatDate(record.startedAt)}, {timeLabel.format(record.startedAt)}
          {record.goal && <strong>{record.goal}</strong>}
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
              <button className="history-row" onClick={() => setSelected(r.id)}>
                <span className="history-date">
                  {formatDate(r.startedAt)}
                  <small>{timeLabel.format(r.startedAt)}</small>
                </span>
                <span className="history-goal">
                  <span data-empty={r.goal === ''}>{r.goal || 'No goal'}</span>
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
          <span className="confirm" role="alertdialog" aria-label="Clear all sessions?">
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
          <button className="button quiet small" onClick={() => setConfirming('all')}>
            Clear history
          </button>
        )}
      </footer>
    </>
  );
}
