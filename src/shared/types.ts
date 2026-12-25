import type { CalibrationHint } from '../core/calibration';
import type { TrackingStatus } from '../core/detector';
import type { EyeCheckStep } from '../core/eyeCheck';
import type { PromptOffer } from '../core/promptPolicy';
import type { SessionPhase } from '../core/session';
import type { CueKind, Sensitivity } from '../core/types';

/** The only thing written to History. Everything needed to redo the score. */
export interface SessionRecord {
  schema: 1;
  id: string;
  /** Wall-clock times, for calendar labels only. */
  startedAt: number;
  endedAt: number;
  goal: string;
  activeMs: number;
  observedMs: number;
  flaggedMs: number;
  cameraUsed: boolean;
  /** Active-time offsets of confirmed episodes. */
  cueTimes: number[];
  resets: number;
  productivity: number | null;
}

export interface CameraDevice {
  id: string;
  label: string;
}

export interface Settings {
  schema: 1;
  cameraCues: boolean;
  /** The user has read the privacy sentence and allowed the camera. */
  cameraExplained: boolean;
  deviceId: string | null;
  devices: CameraDevice[];
  sensitivity: Sensitivity;
  historyEnabled: boolean;
  closeExplained: boolean;
}

export const defaultSettings: Settings = {
  schema: 1,
  cameraCues: true,
  cameraExplained: false,
  deviceId: null,
  devices: [],
  sensitivity: 'standard',
  historyEnabled: true,
  closeExplained: false,
};

export type CameraError =
  | 'denied'
  | 'not-found'
  | 'busy'
  | 'model'
  | 'disconnected'
  | 'timeout'
  | 'no-face';

export type CameraStatus = 'off' | 'starting' | 'failed' | TrackingStatus;
export type CalibrationStep = 'consent' | 'starting' | 'sampling' | 'stalled' | 'failed';
export type PauseReason = 'user' | 'break' | 'system';
export type PromptSurface = 'main' | 'panel' | 'notification';

export interface PromptView {
  id: number;
  kind: CueKind;
  offer: PromptOffer;
  surface: PromptSurface;
}

export interface Snapshot {
  phase: SessionPhase;
  goal: string;
  /** Active time as of this snapshot. The renderer counts on from here. */
  activeMs: number;
  clockRunning: boolean;
  camera: { status: CameraStatus; error: CameraError | null };
  calibration: {
    step: CalibrationStep;
    progress: number;
    hint: CalibrationHint;
    /** True when a session was already under way. */
    inSession: boolean;
  } | null;
  pauseReason: PauseReason | null;
  prompt: PromptView | null;
  game: { token: number; surface: PromptSurface } | null;
  /** `saved`: it belongs in History. `failed`: it could not be written there yet. */
  summary: { record: SessionRecord; saved: boolean; failed: boolean } | null;
  writing: boolean;
  muted: boolean;
  settings: Settings;
  /** A camera test is open from Settings. */
  cameraTest: boolean;
  eyeCheck: { step: EyeCheckStep; hint: CalibrationHint } | null;
  closeNotice: boolean;
  simulation: boolean;
}

export type Command =
  | { type: 'start' }
  | { type: 'set-goal'; goal: string }
  | { type: 'allow-camera' }
  | { type: 'timer-only' }
  | { type: 'retry-camera' }
  | { type: 'cancel-start' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'end' }
  | { type: 'recalibrate' }
  | { type: 'set-cues'; on: boolean }
  | { type: 'set-writing'; on: boolean }
  | { type: 'set-muted'; on: boolean }
  | { type: 'set-sensitivity'; value: Sensitivity }
  | { type: 'set-history'; on: boolean }
  | { type: 'set-device'; id: string | null }
  | { type: 'test-camera'; on: boolean }
  | { type: 'prompt-play'; id: number }
  | { type: 'prompt-break'; id: number }
  | { type: 'prompt-dismiss'; id: number }
  | { type: 'prompt-false-alarm'; id: number }
  | { type: 'prompt-hold'; id: number }
  | { type: 'game-finished'; token: number; completed: boolean }
  | { type: 'answer'; productivity: number | null }
  | { type: 'edit-answer' }
  | { type: 'done' }
  | { type: 'close-notice-seen'; keep: boolean };

export type HistoryRequest =
  | { type: 'list' }
  | { type: 'rate'; id: string; productivity: number | null }
  | { type: 'delete'; id: string }
  | { type: 'clear' };

/** Development only. */
export interface Diagnostics {
  fps: number;
  inferenceMs: number;
  quality: string;
  reason: string | null;
  ratioLeft: number;
  ratioRight: number;
  blink: number;
  pitchDown: number;
  drop: number;
  yaw: number;
  closed: boolean;
  status: CameraStatus;
  episodes: number;
  lastDecision: string;
}
