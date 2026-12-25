/**
 * Every tunable number in Lucid lives here.
 *
 * The detection values are starting hypotheses for a prototype. They are not
 * validated sleep thresholds, and nothing in the app presents them as such.
 * The scoring values are product choices, not clinical measurements.
 *
 * Times are milliseconds and angles are degrees unless a name says otherwise.
 *
 * Where to start:
 * - Prompts for ordinary blinks or glances: raise eye.shut.start a little, to
 *   0.47 at most, or raise eye.longClosureMs.
 * - No prompt when your eyes really were shut: first press Test in Settings. If
 *   Lucid can't tell there either, light and glasses matter more than numbers.
 *   Otherwise lower eye.shut.start, but not below 0.40. At 0.36, a long look
 *   down at a desk already passes for sleep. Keep eye.shut.hold about 0.07
 *   lower than start. With the head level, eye.shutLevel applies instead.
 * - Too many prompts, or too few: prompts.cooldownMs and prompts.maxPerHour.
 *
 * Change one thing at a time, and run `npm test` afterwards. It replays recorded
 * faces, and fails if a glance down is taken for shut eyes, or shut eyes missed.
 */
export const config = {
  capture: {
    width: 640,
    height: 480,
    /** Target inference rate. The spec allows 8 to 12 per second. */
    inferenceFps: 10,
    /** Preview rate, used only while the alignment view is on screen. */
    previewFps: 20,
    previewWidth: 320,
    previewHeight: 240,
    /** Give up on a camera or model that produces nothing for this long. */
    startupTimeoutMs: 20_000,
    /**
     * Mean brightness (0 to 255) outside this range is unusable lighting. It is
     * that of the face, or of the whole picture when there is no face.
     */
    minBrightness: 22,
    maxBrightness: 242,
    /**
     * Sensor grain in a dim room hides shut eyes from the model. When the face,
     * or the picture before a face is found, is darker than this, frames are
     * brightened by maxGain at most. If they are grainy too, they are averaged
     * over about blendMs, which smears blinks, but not long closures. Darkness
     * alone is no reason to average: dark skin in good light is that dark too.
     * Grain is a share of the brightness, about 0.01 to 0.03 in good light.
     */
    dim: { below: 100, maxGain: 3, minGrain: 0.06, blendMs: 220 },
    /** An image that is bit-for-bit identical for this long is a frozen feed. */
    frozenAfterMs: 700,
  },

  calibration: {
    /** Usable face time needed for a baseline. */
    targetMs: 4_000,
    /** Offer Retry or Continue without camera after this long. */
    stallAfterMs: 12_000,
    /** The longest step one frame may add to progress. */
    maxStepMs: 350,
    minSamples: 24,
    /** Plausible open-eye aspect ratios. */
    minEar: 0.14,
    maxEar: 0.62,
    /** The larger baseline eye may not exceed the smaller by more than this. */
    maxEyeAsymmetry: 1.7,
    /** Spread of the open-eye samples relative to their median. */
    maxEarSpread: 0.3,
    /** A median blink score above this means the eyes were mostly shut. */
    maxMedianBlinkScore: 0.45,
    maxYaw: 22,
    maxPitch: 32,
    /** Largest acceptable head movement during calibration (standard range). */
    maxPitchRange: 14,
    /** Close a camera that has waited this long for a face to line up. */
    abandonAfterMs: 90_000,
    /** Resuming within this time reuses the baseline after a brief check. */
    baselineMaxAgeMs: 30 * 60_000,
    /** Frames in that check, and the least eye openness that passes it. */
    checkSamples: 12,
    checkMinRatio: 0.75,
  },

  eye: {
    /** Both normalized ratios must fall below this to start a closure. */
    closeBelow: 0.52,
    /** Both must rise above this to confirm that the eyes reopened. */
    openAbove: 0.68,
    /**
     * Looking down also lowers the upper lids, often below closeBelow, so a low
     * ratio alone proves nothing. The model's blink score separates the two.
     * What counts is how far it rises above the larger ratio. Measured on
     * footage of real people: 0.35 to 0.7 for shut eyes, from 0.25 behind
     * glasses, and usually under 0.35 while looking down.
     * The evidence must last as long as the closure, since many glances down
     * begin with a blink.
     */
    shut: { start: 0.43, hold: 0.36 },
    /**
     * Up to maxPitch degrees down, less is enough. Real glasses need it: of 16
     * slow closures behind them, it recognizes 10 instead of 6.
     */
    shutLevel: { maxPitch: 8, start: 0.35, hold: 0.26 },
    /**
     * The model scores shut eyes as looking down, at 0.4 or more. A dark glasses
     * frame that covers the eyes as the head sinks scores under 0.2, although
     * it looks shut in every other way.
     */
    shutMinLookDown: 0.3,
    /**
     * Some people score as high as shut eyes while they look down. But then the
     * head moves too, by this many degrees within onsetMs of the lids. That is a
     * glance until the head is back, or the eyes are wide open where it is now.
     * During a glance, the gap and the gaze score together must be this high.
     *
     * Checked on footage of 19 drivers, with each look down and closure held for
     * 2.5 seconds: 25 looks down gave 10 cues without this rule and none with
     * it, while 40 instead of 42 of 54 closures were noticed. Lower limits in
     * shutLevel then made that 44.
     */
    glance: {
      onsetMs: 600,
      pitch: 6,
      yaw: 12,
      backPitch: 3,
      backYaw: 8,
      shut: { start: 1.45, hold: 1.33 },
    },
    /**
     * Below this gap, low lids are clearly not shut and count as observed. In
     * between, or tilted further than maxPitch, they are unknown.
     */
    lowered: { below: 0.1, maxPitch: 15 },
    medianWindow: 3,
    /** A continuous bilateral closure of this length is a strong cue. */
    longClosureMs: 1_800,
    /** Closures at least this long count towards the repeated pattern. */
    slowClosureMs: 650,
    repeatedCount: 3,
    repeatedWindowMs: 35_000,
  },

  /** The camera test in Settings. */
  eyeCheck: {
    /** Eyes seen shut for this long pass the test. */
    shutMs: 1_000,
    /** Suggest what may be in the way after this long without noticing. */
    missedAfterMs: 9_000,
  },

  posture: {
    /** Downward face movement as a fraction of the baseline face height. */
    dropFraction: 0.2,
    /** Downward head tilt relative to baseline. */
    pitchDown: 15,
    sustainMs: 12_000,
    /** Brief unknown readings that do not restart the 12 second count. */
    gapToleranceMs: 1_000,
    /** A slow closure must have happened this recently to support the cue. */
    supportWindowMs: 20_000,
  },

  quality: {
    /** A longer gap between usable frames breaks a closure. */
    maxGapMs: 350,
    /** Tracking lost for this long clears older candidate evidence. */
    clearEvidenceAfterMs: 3_000,
    /** Tracking lost for this long must settle again before new evidence. */
    unsettleAfterMs: 1_500,
    settleMs: 2_000,
    /** Open, steady eyes for this long end an episode and re-arm detection. */
    rearmMs: 3_000,
    maxYaw: 30,
    maxPitchDown: 25,
    maxPitchUp: 25,
    /** In writing mode, eyes are trusted only close to the neutral angle. */
    writingMaxPitchDown: 12,
    /** Per-frame changes beyond these are treated as a jump in viewpoint. */
    jumpFaceHeights: 0.6,
    jumpScale: 0.35,
    jumpYaw: 28,
    /** Switch to another face when it is this many times larger. */
    clearlyNearer: 1.4,
    minFaceHeightPx: 70,
    /**
     * Differences from baseline that make a view unknown, since it may be someone
     * else. After viewChangeSustainMs they need a recalibration.
     */
    viewScaleMin: 0.55,
    viewScaleMax: 1.8,
    viewShiftFaceHeights: 1.3,
    viewChangeSustainMs: 20_000,
    /** Wait this long before showing "View unclear". */
    unclearAfterMs: 2_500,
  },

  prompts: {
    gracePeriodMs: 60_000,
    cooldownMs: 8 * 60_000,
    maxPerHour: 3,
    hourMs: 60 * 60_000,
    falseAlarmSuppressMs: 15 * 60_000,
    /** Fade away without a response after this long. */
    timeoutMs: 12_000,
    /** Extra time while the small options menu is open. */
    menuTimeoutMs: 30_000,
    /** After this many resets in the window, offer a break instead. */
    resetsBeforeBreak: 2,
    resetWindowMs: 45 * 60_000,
    quiet: {
      cooldownMs: 15 * 60_000,
      longClosureMs: 2_400,
      repeatedCount: 4,
    },
  },

  orbit: {
    rounds: [
      { width: 85, revolutionMs: 2_600 },
      { width: 72, revolutionMs: 2_450 },
      { width: 60, revolutionMs: 2_300 },
    ],
    roundLimitMs: 3_400,
    readyMs: 700,
    feedbackMs: 620,
    doneMs: 1_400,
    /** Input this soon after a round begins is an accidental double tap. */
    ignoreInputMs: 220,
    /** Least time from the start of a round until the target can be hit. */
    minReactionMs: 750,
    /** The pearl has a width, so its edge touching the arc counts. */
    hitMarginDeg: 3,
    /** Reduced motion: when the still target fills, and how long it stays. */
    stillDelayMs: [900, 2_100] as readonly [number, number],
    stillWindowMs: 1_100,
    /** The main process resumes studying if the game never reports back. */
    watchdogMs: 30_000,
  },

  score: {
    blockMs: 15_000,
    /** Fraction of a block that needs valid observation to be usable. */
    blockCoverage: 0.7,
    minObservedMs: 120_000,
    minCoverage: 0.6,
    /**
     * Everyone blinks, but one attentive driver did so fully only 0.4 times a
     * minute. If minMs in good light shows fewer than perMinute, something such
     * as thick glasses hides the blinks. Then shut eyes would look open too, so
     * the camera time counts as unknown. A blink is a frame whose gap (see
     * eye.shut) reaches this value.
     */
    blinks: { gap: 0.2, perMinute: 0.1, minMs: 600_000 },
    weights: { productivity: 0.6, alertness: 0.4 },
  },

  insight: {
    minSessionMs: 20 * 60_000,
    finalWindowMs: 10 * 60_000,
    minEpisodes: 3,
  },

  session: {
    goalMaxLength: 100,
    tickMs: 250,
    /** A longer silence between ticks was sleep or a stall, and is not counted. */
    maxTickGapMs: 5_000,
    /** A silence this long also pauses the session. */
    pauseAfterGapMs: 60_000,
    /**
     * The display stays on while studying, also during long work on paper. With
     * no input and no face for this long, the session was probably forgotten,
     * so the Mac may sleep, which pauses it.
     */
    keepAwakeMs: 45 * 60_000,
    /** Sessions shorter than this show a summary but are not saved. */
    minSavedMs: 10_000,
    /** An unfinished session is written to disk this often, in case of a crash. */
    draftEveryMs: 60_000,
    historyLimit: 1_000,
  },
} as const;
