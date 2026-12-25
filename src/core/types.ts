/** Numbers derived from one processed camera frame. No image data is kept. */
export interface FaceSample {
  /** Monotonic time of the frame, in ms. */
  t: number;
  /** What the capture process could see. Only 'ok' samples carry a face. */
  quality: 'ok' | 'no-face' | 'poor-light' | 'frozen';
  /** The picture is so dark and grainy that frames are averaged, which hides blinks. */
  dim: boolean;
  earLeft: number;
  earRight: number;
  /** The model's blink scores, 0 to 1. */
  blinkLeft: number;
  blinkRight: number;
  /** The model's score for a downward gaze, both eyes. High for shut eyes too. */
  lookDown: number;
  /** Degrees. Positive pitch is chin down. */
  pitch: number;
  yaw: number;
  /** Physical pixels at capture resolution. */
  faceHeight: number;
  centerX: number;
  centerY: number;
}

export interface Baseline {
  earLeft: number;
  earRight: number;
  pitch: number;
  yaw: number;
  faceHeight: number;
  centerX: number;
  centerY: number;
}

export interface Interval {
  start: number;
  end: number;
}

export type CueKind = 'long-closure' | 'repeated-closures' | 'head-dip';
export type Sensitivity = 'standard' | 'quiet';

/** One confirmed stretch of drowsiness evidence. Overlapping cues share one. */
export interface Episode {
  id: number;
  kind: CueKind;
  /** The intervals that may flag scoring blocks. */
  intervals: Interval[];
  invalidated: boolean;
}

/** A fresh cue that the prompt policy may act on. */
export interface Cue {
  episodeId: number;
  kind: CueKind;
  /** Standard sensitivity acts on standard cues, Quiet only on quiet cues. */
  level: Sensitivity;
  t: number;
}
