import type { Snapshot } from '../shared/types';

/** The session state machine. Side effects live in the controller. */

export type SessionPhase =
  | 'idle'
  | 'calibrating'
  | 'studying'
  | 'paused'
  | 'playing'
  | 'reviewing'
  | 'complete';

export type SessionEvent =
  | 'start-with-camera'
  | 'start-timer-only'
  | 'cancel-start'
  | 'camera-ready'
  | 'calibrate'
  | 'pause'
  | 'resume'
  | 'resume-with-calibration'
  | 'play'
  | 'game-over'
  | 'end'
  | 'answered'
  | 'edit-answer'
  | 'done';

const table: Record<SessionPhase, Partial<Record<SessionEvent, SessionPhase>>> = {
  idle: { 'start-with-camera': 'calibrating', 'start-timer-only': 'studying' },
  calibrating: {
    'camera-ready': 'studying',
    'start-timer-only': 'studying',
    'cancel-start': 'idle',
    pause: 'paused',
    end: 'reviewing',
  },
  studying: { pause: 'paused', play: 'playing', calibrate: 'calibrating', end: 'reviewing' },
  paused: { resume: 'studying', 'resume-with-calibration': 'calibrating', end: 'reviewing' },
  playing: { 'game-over': 'studying', pause: 'paused', end: 'reviewing' },
  reviewing: { answered: 'complete' },
  complete: { 'edit-answer': 'reviewing', done: 'idle' },
};

/** The next phase, or null when the event is not allowed now. */
export function transition(phase: SessionPhase, event: SessionEvent): SessionPhase | null {
  return table[phase][event] ?? null;
}

/** Phases that belong to an unfinished session. */
export const inSession = (phase: SessionPhase): boolean =>
  phase === 'calibrating' || phase === 'studying' || phase === 'paused' || phase === 'playing';

/** Whether to show camera cues as on: while studying the camera itself, otherwise the preference. */
export const cuesShownOn = ({ phase, camera, settings }: Snapshot): boolean =>
  phase === 'studying' ? camera.status !== 'off' && camera.status !== 'failed' : settings.cameraCues;
