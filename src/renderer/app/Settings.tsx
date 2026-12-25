import { useEffect, type ReactNode } from 'react';
import { inSession } from '../../core/session';
import type { Snapshot } from '../../shared/types';
import { calibrationHints, cameraErrors, eyeCheckText } from './copy';
import { Preview } from './Preview';
import { Switch } from './Switch';

const { send } = window.lucid;

function Row({ label, note, children }: { label: string; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="setting">
      <div className="setting-text">
        <span>{label}</span>
        {note && <small>{note}</small>}
      </div>
      {children}
    </div>
  );
}

export function Settings({ snapshot, onPractice }: { snapshot: Snapshot; onPractice(): void }) {
  const { settings, phase, camera, cameraTest, eyeCheck, muted, writing } = snapshot;
  const active = inSession(phase);
  const canTest = phase === 'idle' || phase === 'complete';
  const canPractice = canTest || phase === 'paused';
  const cuesOn = phase === 'studying' ? camera.status !== 'off' && camera.status !== 'failed' : settings.cameraCues;

  // Leaving Settings always closes a camera test.
  useEffect(() => () => send({ type: 'test-camera', on: false }), []);

  const { error } = camera;
  return (
    <div className="settings">
      <Row label="Camera cues" note="Notices long blinks and head dips during a session.">
        <Switch
          label="Camera cues"
          checked={cuesOn}
          disabled={phase === 'playing'}
          onChange={(on) => send({ type: 'set-cues', on })}
        />
      </Row>
      {error && (
        <div className="setting-problem" role="status">
          <p>{cameraErrors[error].long}</p>
          {error === 'denied' && (
            <button className="link" onClick={() => window.lucid.openPrivacySettings()}>
              Open System Settings
            </button>
          )}
          {(phase === 'studying' || canTest) && (
            <button
              className="link"
              onClick={() => send(phase === 'studying' ? { type: 'retry-camera' } : { type: 'test-camera', on: true })}
            >
              Try again
            </button>
          )}
        </div>
      )}
      <Row label="Camera">
        <span className="setting-controls">
          <select
            aria-label="Camera device"
            value={settings.deviceId ?? ''}
            onChange={(event) => send({ type: 'set-device', id: event.target.value || null })}
          >
            <option value="">Default camera</option>
            {settings.devices.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
          {canTest ? (
            <button className="button secondary small" onClick={() => send({ type: 'test-camera', on: !cameraTest })}>
              {cameraTest ? 'Stop' : 'Test'}
            </button>
          ) : (
            <button
              className="button secondary small"
              disabled={phase !== 'studying' || error !== null}
              onClick={() => send({ type: 'recalibrate' })}
            >
              Recalibrate
            </button>
          )}
        </span>
      </Row>
      {cameraTest && (
        <div className="camera-test">
          <Preview className="camera-test-video" />
          {camera.status === 'starting' && <span>Starting the camera…</span>}
        </div>
      )}
      {eyeCheck && camera.status !== 'starting' && (
        <p className="eye-check" data-step={eyeCheck.step} role="status">
          {eyeCheckText[eyeCheck.step] ?? calibrationHints[eyeCheck.hint]}
        </p>
      )}
      <Row
        label="Sensitivity"
        note={
          settings.sensitivity === 'quiet'
            ? 'Longer closures only, every 15 minutes at most.'
            : 'At most one prompt every 8 minutes.'
        }
      >
        <div className="segmented" role="group" aria-label="Sensitivity">
          {(['standard', 'quiet'] as const).map((value) => (
            <button
              key={value}
              aria-pressed={settings.sensitivity === value}
              onClick={() => send({ type: 'set-sensitivity', value })}
            >
              {value === 'standard' ? 'Standard' : 'Quiet'}
            </button>
          ))}
        </div>
      </Row>
      <Row label="Writing on paper" note="Ignores head position while you look down at your work.">
        <Switch label="Writing on paper" checked={writing} onChange={(on) => send({ type: 'set-writing', on })} />
      </Row>
      {active && (
        <Row label="Mute until session ends" note="Keeps scoring, without prompts.">
          <Switch label="Mute until session ends" checked={muted} onChange={(on) => send({ type: 'set-muted', on })} />
        </Row>
      )}
      <Row label="Keep history" note="A short summary of each session, on this Mac only.">
        <Switch
          label="Keep history"
          checked={settings.historyEnabled}
          onChange={(on) => send({ type: 'set-history', on })}
        />
      </Row>
      <Row label="Orbit" note={canPractice ? 'The ten-second reset game.' : 'Pause your session to practise.'}>
        <button className="button secondary small" disabled={!canPractice} onClick={onPractice}>
          Try Orbit
        </button>
      </Row>
      <details className="privacy">
        <summary>Privacy</summary>
        <p>
          The camera is open only during a session, a calibration or a camera test. Each picture is measured in memory
          and dropped. Lucid never saves or sends video, face data, your goals or your scores, and it never sees your
          screen or your typing.
        </p>
      </details>
    </div>
  );
}
