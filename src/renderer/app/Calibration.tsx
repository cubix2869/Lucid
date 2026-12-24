import type { Snapshot } from '../../shared/types';
import { Halo } from '../shared/Halo';
import { CameraIcon } from '../shared/icons';
import { calibrationHints, cameraErrors } from './copy';
import { Preview } from './Preview';

const { send } = window.lucid;

/** Permission, alignment and every way they can fail, inside the same halo. */
export function Calibration({ snapshot, ring }: { snapshot: Snapshot; ring: number }) {
  const { step, progress, hint, inSession } = snapshot.calibration!;
  const { error } = snapshot.camera;
  const live = step === 'sampling' || step === 'stalled';
  const withoutCamera = inSession ? 'Continue without camera' : 'Use timer only';

  return (
    <div className="scene">
      <Halo size={ring} tone="quiet" breathing={false} fraction={live ? progress : null}>
        {step === 'consent' || step === 'failed' ? (
          <span className="halo-symbol">
            <CameraIcon off={step === 'failed'} />
          </span>
        ) : (
          <div className="alignment" style={{ width: ring * 0.8, height: ring * 0.8 }}>
            <Preview className="alignment-video" />
            <svg className="alignment-guide" viewBox="0 0 100 100" aria-hidden="true">
              <ellipse cx="50" cy="50" rx="23" ry="31" />
            </svg>
          </div>
        )}
      </Halo>

      {step === 'consent' && (
        <div className="controls">
          <p className="message">Eye and head movement are processed on this Mac, and video isn’t saved.</p>
          <div className="button-row">
            <button className="button primary large" autoFocus onClick={() => send({ type: 'allow-camera' })}>
              Allow camera
            </button>
            <button className="button quiet large" onClick={() => send({ type: 'timer-only' })}>
              Use timer only
            </button>
          </div>
        </div>
      )}

      {step === 'starting' && (
        <div className="controls">
          <p className="message" role="status">
            Starting the camera…
          </p>
          <div className="button-row">
            <button className="button quiet large" onClick={() => send({ type: 'timer-only' })}>
              {withoutCamera}
            </button>
          </div>
        </div>
      )}

      {live && (
        <div className="controls">
          <p className="message" role="status">
            {step === 'stalled' ? 'Lucid couldn’t get a clear view.' : calibrationHints[hint]}
          </p>
          <div className="button-row">
            {step === 'stalled' && (
              <button className="button primary large" autoFocus onClick={() => send({ type: 'retry-camera' })}>
                Retry
              </button>
            )}
            {!inSession && step === 'sampling' && (
              <button className="button quiet large" onClick={() => send({ type: 'cancel-start' })}>
                Cancel
              </button>
            )}
            {(inSession || step === 'stalled') && (
              <button className="button quiet large" onClick={() => send({ type: 'timer-only' })}>
                Continue without camera
              </button>
            )}
          </div>
        </div>
      )}

      {step === 'failed' && (
        <div className="controls">
          <p className="message" role="status">
            {cameraErrors[error ?? 'busy'].long}
          </p>
          <div className="button-row">
            <button className="button primary large" autoFocus onClick={() => send({ type: 'timer-only' })}>
              Continue without camera
            </button>
            <button className="button quiet large" onClick={() => send({ type: 'retry-camera' })}>
              Retry
            </button>
          </div>
          {error === 'denied' && (
            <button className="link" onClick={() => window.lucid.openPrivacySettings()}>
              Open System Settings
            </button>
          )}
        </div>
      )}
    </div>
  );
}
