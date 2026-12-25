import type { CalibrationHint } from '../../core/calibration';
import type { EyeCheckStep } from '../../core/eyeCheck';
import type { ScoreResult, ScoreType } from '../../core/score';
import type { CameraError } from '../../shared/types';

export const cameraErrors: Record<CameraError, { short: string; long: string }> = {
  denied: {
    short: 'Camera not allowed',
    long: 'macOS is not letting Lucid use the camera. You can allow it in System Settings, under Privacy & Security, Camera.',
  },
  'not-found': { short: 'No camera found', long: 'No camera is connected.' },
  busy: { short: 'Camera in use', long: 'The camera did not open. Another app may be using it.' },
  model: { short: 'Face detection unavailable', long: 'Face detection could not start. Reinstalling Lucid may help.' },
  disconnected: { short: 'Camera disconnected', long: 'The camera was disconnected.' },
  timeout: { short: 'Camera not responding', long: 'The camera took too long to start.' },
  'no-face': { short: 'Camera off', long: 'Lucid closed the camera because it could not see a face.' },
};

export const calibrationHints: Record<CalibrationHint, string> = {
  'look-at-screen': 'Sit comfortably and look at the screen.',
  'no-face': 'Move so that your face is in the ring.',
  'poor-light': 'There is not enough even light on your face.',
  'turn-to-screen': 'Turn to face the screen.',
  'move-closer': 'Move a little closer.',
  'open-eyes': 'Look at the screen as you normally would.',
};

export const eyeCheckText: Record<EyeCheckStep, string | null> = {
  // The calibration hint says what to do.
  open: null,
  shut: 'Now close your eyes for three seconds.',
  seen: 'Lucid can tell when your eyes are shut.',
  missed: 'Lucid can’t tell when your eyes are shut. More light, sitting closer or glasses with thinner frames may help.',
};

export const scoreLabels: Record<ScoreType, string> = {
  combined: 'Study Score',
  productivity: 'Productivity only',
  alertness: 'Alertness only',
  none: 'No score',
};

export function issueText(score: ScoreResult): string | null {
  switch (score.issue) {
    case 'camera-off':
      return 'Camera off';
    case 'limited-coverage':
      return 'Limited camera coverage';
    case 'short-observation':
      return 'Too little camera time';
    case null:
      return null;
  }
}
