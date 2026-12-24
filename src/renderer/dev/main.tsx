import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { scenarios, type ScenarioName } from '../../core/simulation';
import type { Diagnostics } from '../../shared/types';
import '../shared/base.css';
import './dev.css';

const number = (v: number, digits = 2): string => (Number.isFinite(v) ? v.toFixed(digits) : '–');

function Dev() {
  const [d, setDiagnostics] = useState<Diagnostics | null>(null);
  useEffect(() => window.dev.onDiagnostics(setDiagnostics), []);
  const rows: [string, string][] = d
    ? [
        ['Status', d.status],
        ['Quality', d.reason ?? d.quality],
        ['Samples per second', number(d.fps, 1)],
        ['Inference', `${number(d.inferenceMs, 1)} ms`],
        ['Left eye / baseline', number(d.ratioLeft)],
        ['Right eye / baseline', number(d.ratioRight)],
        ['Blink score', number(d.blink)],
        ['Closed', d.closed ? 'yes' : 'no'],
        ['Head pitch down', `${number(d.pitchDown, 1)}°`],
        ['Head yaw', `${number(d.yaw, 1)}°`],
        ['Head drop', number(d.drop)],
        ['Episodes', String(d.episodes)],
        ['Last cue', d.lastDecision],
      ]
    : [];
  return (
    <main className="dev">
      <h1>Diagnostics</h1>
      {d ? (
        <dl>
          {rows.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p>Start a session to see the signal.</p>
      )}
      <h2>Simulated events</h2>
      <p>These work only when Lucid was started with “npm run simulate”.</p>
      <div className="dev-events">
        {(Object.keys(scenarios) as ScenarioName[]).map((name) => (
          <button key={name} className="button secondary small" onClick={() => window.dev.play(name)}>
            {name}
          </button>
        ))}
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Dev />);
