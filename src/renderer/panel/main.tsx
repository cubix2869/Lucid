import { StrictMode, useCallback, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { PromptView } from '../../shared/types';
import { OrbitGame } from '../shared/OrbitGame';
import { PromptCard } from '../shared/PromptCard';
import { useSnapshot } from '../shared/state';
import '../shared/base.css';
import './panel.css';

type View = { kind: 'game'; token: number } | { kind: 'prompt'; prompt: PromptView };

function Panel() {
  const snapshot = useSnapshot();
  const { game, prompt } = snapshot ?? {};
  let view: View | null = null;
  if (game?.surface === 'panel') view = { kind: 'game', token: game.token };
  else if (prompt?.surface === 'panel') view = { kind: 'prompt', prompt };

  // The window fades out after its content is gone, so keep the last view.
  const last = useRef<View | null>(null);
  useEffect(() => {
    if (view) last.current = view;
  });
  const shown = view ?? last.current;
  const finish = useCallback((token: number, completed: boolean) => {
    window.lucid.send({ type: 'game-finished', token, completed });
  }, []);

  return (
    <main className="panel" data-leaving={view === null}>
      {shown?.kind === 'game' && (
        <OrbitGame key={shown.token} size={188} onFinish={(completed) => finish(shown.token, completed)} />
      )}
      {shown?.kind === 'prompt' && <PromptCard key={shown.prompt.id} prompt={shown.prompt} />}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Panel />
  </StrictMode>,
);
