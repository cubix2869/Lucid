import type { Baseline, FaceSample } from './types';

/**
 * Synthetic face signals. Used by the tests and by the development-only
 * simulation, which feeds them through the real detector and prompt policy.
 */

export const simulatedBaseline: Baseline = {
  earLeft: 0.3,
  earRight: 0.29,
  pitch: 4,
  yaw: 0,
  faceHeight: 180,
  centerX: 320,
  centerY: 240,
};

export interface Pose {
  /** Eye openness relative to baseline, for each eye. */
  left: number;
  right: number;
  blink: number;
  lookDown: number;
  pitchDown: number;
  /** Fraction of the face height. */
  drop: number;
  yaw: number;
  quality: FaceSample['quality'];
  dim: boolean;
}

export const restingPose: Pose = {
  left: 1,
  right: 1,
  blink: 0.05,
  lookDown: 0.3,
  pitchDown: 0,
  drop: 0,
  yaw: 0,
  quality: 'ok',
  dim: false,
};

export const closedPose: Partial<Pose> = { left: 0.2, right: 0.2, blink: 0.75, lookDown: 0.8 };

export function poseToSample(t: number, pose: Pose): FaceSample {
  const b = simulatedBaseline;
  return {
    t,
    quality: pose.quality,
    dim: pose.dim,
    earLeft: b.earLeft * pose.left,
    earRight: b.earRight * pose.right,
    blinkLeft: pose.blink,
    blinkRight: pose.blink,
    lookDown: pose.lookDown,
    pitch: b.pitch + pose.pitchDown,
    yaw: b.yaw + pose.yaw,
    faceHeight: b.faceHeight,
    centerX: b.centerX,
    centerY: b.centerY + b.faceHeight * pose.drop,
  };
}

/** One step of a scenario: a pose held for a duration. Null sends no frames. */
export type ScenarioStep = readonly [ms: number, pose: Partial<Pose> | null];

const blinkOnce: ScenarioStep = [150, closedPose];
const slowBlink: ScenarioStep = [900, closedPose];

export const scenarios = {
  normal: [[2_800, {}], blinkOnce, [3_600, {}], blinkOnce],
  'long closure': [[1_000, {}], [2_800, closedPose], [6_000, {}]],
  'slow blinks': [[1_000, {}], slowBlink, [5_000, {}], slowBlink, [5_000, {}], slowBlink, [5_000, {}]],
  'head drop': [
    [1_000, {}],
    [9_000, { drop: 0.28, pitchDown: 18 }],
    [900, { ...closedPose, drop: 0.28, pitchDown: 18 }],
    [6_000, { drop: 0.28, pitchDown: 18 }],
    [5_000, {}],
  ],
  'glance down': [[1_000, {}], [6_000, { left: 0.44, right: 0.42, blink: 0.38 }], [4_000, {}]],
  'lost tracking': [[1_000, {}], [8_000, { quality: 'no-face' }], [4_000, {}]],
  'frozen feed': [[1_000, {}], [500, closedPose], [5_000, null], [4_000, {}]],
} as const satisfies Record<string, readonly ScenarioStep[]>;

export type ScenarioName = keyof typeof scenarios;

/** Plays steps in order, then returns to the normal pattern. */
export class ScenarioPlayer {
  private steps: ScenarioStep[] = [];
  private stepStart: number | null = null;

  play(name: ScenarioName): void {
    this.steps = [...scenarios[name]];
    this.stepStart = null;
  }

  sampleAt(t: number): FaceSample | null {
    this.stepStart ??= t;
    while (this.steps.length > 0 && t - this.stepStart >= this.steps[0]![0]) {
      this.stepStart += this.steps[0]![0];
      this.steps.shift();
    }
    if (this.steps.length === 0) {
      this.steps = [...scenarios.normal];
      this.stepStart = t;
    }
    const pose = this.steps[0]![1];
    return pose === null ? null : poseToSample(t, { ...restingPose, ...pose });
  }
}
