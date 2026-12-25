import type { Snapshot } from '../../shared/types';
import { Halo } from '../shared/Halo';
import { CameraIcon, PauseIcon, PenIcon, PlayIcon } from '../shared/icons';
import { Calibration } from './Calibration';
import { cameraErrors } from './copy';
import { Goal } from './Goal';
import { useActiveTime } from './hooks';
import { Switch } from './Switch';
import { TimeDisplay } from './TimeDisplay';

const { send } = window.lucid;

export function Session({ snapshot, ring }: { snapshot: Snapshot; ring: number }) {
  const elapsed = useActiveTime(snapshot);
  const { phase } = snapshot;
  if (phase === 'calibrating') return <Calibration snapshot={snapshot} ring={ring} />;
  const paused = phase === 'paused';

  return (
    <div className="scene">
      <Halo size={ring} tone={paused ? 'quiet' : 'full'}>
        <TimeDisplay ms={elapsed} size={ring} dimmed={paused} />
        {phase === 'idle' ? (
          <Goal goal={snapshot.goal} />
        ) : (
          snapshot.goal && <p className="goal-label" dir="auto">{snapshot.goal}</p>
        )}
      </Halo>
      {phase === 'idle' && <IdleControls snapshot={snapshot} />}
      {phase === 'studying' && <StudyControls snapshot={snapshot} />}
      {phase === 'playing' && <p className="status-line">Orbit is open in the corner.</p>}
      {paused && <PausedControls snapshot={snapshot} />}
    </div>
  );
}

function IdleControls({ snapshot }: { snapshot: Snapshot }) {
  const on = snapshot.settings.cameraCues;
  return (
    <div className="controls">
      <button className="button primary large" onClick={() => send({ type: 'start' })}>
        <PlayIcon />
        Start session
      </button>
      <label className="cue-toggle">
        <CameraIcon off={!on} />
        <span>Camera cues</span>
        <Switch checked={on} label="Camera cues" onChange={(next) => send({ type: 'set-cues', on: next })} />
      </label>
    </div>
  );
}

function StudyControls({ snapshot }: { snapshot: Snapshot }) {
  return (
    <div className="controls">
      <div className="button-row">
        <button className="button secondary large" onClick={() => send({ type: 'pause' })}>
          <PauseIcon />
          Pause
        </button>
        <button className="button quiet large" onClick={() => send({ type: 'end' })}>
          End
        </button>
      </div>
      <CameraLine snapshot={snapshot} />
    </div>
  );
}

/** One calm line about the camera, with the single action that fits it. */
function CameraLine({ snapshot }: { snapshot: Snapshot }) {
  const { camera, writing } = snapshot;
  const { status, error } = camera;
  // A camera that needs attention matters more than the writing mode.
  if (writing && (status === 'watching' || status === 'settling' || status === 'unclear')) {
    return (
      <p className="status-line">
        <PenIcon />
        Writing on paper
        <button className="link" onClick={() => send({ type: 'set-writing', on: false })}>
          Switch back
        </button>
      </p>
    );
  }
  if (status === 'off' || status === 'failed') {
    return (
      <p className="status-line">
        <CameraIcon off />
        {error ? cameraErrors[error].short : 'Camera off'}
        <button className="link" onClick={() => send({ type: 'set-cues', on: true })}>
          {error ? 'Try again' : 'Turn on'}
        </button>
      </p>
    );
  }
  const label = {
    starting: 'Camera starting',
    settling: 'Watching for long blinks',
    watching: 'Watching for long blinks',
    unclear: 'View unclear',
    'view-changed': 'Your view has changed',
  }[status];
  return (
    <p className="status-line">
      <CameraIcon />
      {label}
      {status === 'view-changed' ? (
        <button className="link" onClick={() => send({ type: 'recalibrate' })}>
          Recalibrate
        </button>
      ) : (
        <button className="link" onClick={() => send({ type: 'set-cues', on: false })}>
          Turn off
        </button>
      )}
    </p>
  );
}

function PausedControls({ snapshot }: { snapshot: Snapshot }) {
  const reason = {
    user: 'Paused',
    break: 'On a break. Take the time you need.',
    system: 'Paused while your Mac was locked or asleep.',
  }[snapshot.pauseReason ?? 'user'];
  return (
    <div className="controls">
      <div className="button-row">
        <button className="button primary large" autoFocus onClick={() => send({ type: 'resume' })}>
          <PlayIcon />
          Resume
        </button>
        <button className="button quiet large" onClick={() => send({ type: 'end' })}>
          End
        </button>
      </div>
      <p className="status-line" role="status">
        {reason}
      </p>
    </div>
  );
}
