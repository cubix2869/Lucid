import { useCallback, useEffect, useState } from 'react';
import { HistoryIcon, LucidMark, SettingsIcon } from '../shared/icons';
import { OrbitGame } from '../shared/OrbitGame';
import { PromptCard } from '../shared/PromptCard';
import { useSnapshot } from '../shared/state';
import { CloseNotice } from './CloseNotice';
import { History } from './History';
import { useRingSize, useWindowVisible } from './hooks';
import { Review } from './Review';
import { Session } from './Session';
import { Settings } from './Settings';
import { Sheet } from './Sheet';
import { Summary } from './Summary';

type View = 'history' | 'settings' | 'practice' | null;

export function App() {
  const snapshot = useSnapshot();
  const [view, setView] = useState<View>(null);
  const visible = useWindowVisible();
  const ring = useRingSize();
  const close = useCallback(() => setView(null), []);

  useEffect(() => window.lucid.reportVisibility(visible), [visible]);
  useEffect(() => window.lucid.onOpen(setView), []);

  const phase = snapshot?.phase;
  const token = snapshot?.game?.surface !== 'panel' ? (snapshot?.game?.token ?? null) : null;
  // A session that needs the window takes it back from a practice game.
  const mayPractice = phase === 'idle' || phase === 'paused' || phase === 'complete';
  // Calibration, a game and the final question need the window to themselves.
  const alone = phase === 'calibrating' || phase === 'reviewing' || token !== null;
  useEffect(() => {
    setView((v) => (alone || (v === 'practice' && !mayPractice) ? null : v));
  }, [alone, mayPractice]);

  const finishGame = useCallback(
    (completed: boolean) => {
      if (token !== null) window.lucid.send({ type: 'game-finished', token, completed });
    },
    [token],
  );
  if (!snapshot) return null;

  const { prompt, summary } = snapshot;
  const practicing = view === 'practice' && mayPractice;
  // An open sheet makes everything outside it unreachable, so it takes the prompt in.
  const card = prompt && prompt.surface !== 'panel' && (
    <aside className="prompt-corner">
      <PromptCard key={prompt.id} prompt={prompt} />
    </aside>
  );

  return (
    <div className="app">
      <header className="titlebar">
        <h1 className="wordmark">
          <LucidMark />
          Lucid
        </h1>
        {snapshot.simulation && <span className="simulation-badge">Simulated camera</span>}
        <nav className="titlebar-actions">
          <button className="icon-button" aria-label="History" title="History" onClick={() => setView('history')}>
            <HistoryIcon />
          </button>
          <button className="icon-button" aria-label="Settings" title="Settings" onClick={() => setView('settings')}>
            <SettingsIcon />
          </button>
        </nav>
      </header>

      <main className="stage">
        {practicing ? (
          <OrbitGame size={Math.min(ring, 340)} practice onFinish={close} />
        ) : token !== null ? (
          <OrbitGame key={token} size={Math.min(ring, 340)} onFinish={finishGame} />
        ) : phase === 'reviewing' && summary ? (
          <Review record={summary.record} />
        ) : phase === 'complete' && summary ? (
          <Summary
            key={summary.record.id}
            record={summary.record}
            unsaved={!summary.saved && !snapshot.simulation}
            failed={summary.failed}
            reveal
            onEdit={() => window.lucid.send({ type: 'edit-answer' })}
            onDone={() => window.lucid.send({ type: 'done' })}
          />
        ) : (
          <Session snapshot={snapshot} ring={ring} />
        )}
      </main>

      {view !== 'history' && view !== 'settings' && card}
      <Sheet title="History" open={view === 'history'} onClose={close} above={card}>
        <History />
      </Sheet>
      <Sheet title="Settings" open={view === 'settings'} onClose={close} above={card}>
        <Settings snapshot={snapshot} onPractice={() => setView('practice')} />
      </Sheet>
      <CloseNotice open={snapshot.closeNotice} />
    </div>
  );
}
