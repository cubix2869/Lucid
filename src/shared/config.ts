/**
 * Every tunable number in Lucid lives here.
 *
 * The detection values are starting hypotheses for a prototype. They are not
 * validated sleep thresholds, and nothing in the app presents them as such.
 * The scoring values are product choices, not clinical measurements.
 *
 * Times are milliseconds and angles are degrees unless a name says otherwise.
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
    /** Mean brightness (0 to 255) outside this range is unusable lighting. */
    minBrightness: 22,
    maxBrightness: 242,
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
     * Looking down also lowers the upper lids, to roughly 0.35 to 0.55 of the
     * open ratio in tests with the bundled model, so a low ratio alone proves
     * nothing. The model's blink score separates the two: in those tests it
     * stayed near or below the ratio in a glance down, and rose well above it
     * when the eyes were shut. A closure needs either a high score or a score
     * that exceeds the larger ratio by a margin. It must keep that evidence
     * while it lasts, since many glances down begin with a blink. Low ratios
     * without it count as unknown.
     */
    startClosure: { blinkScore: 0.5, margin: 0.08 },
    holdClosure: { blinkScore: 0.45, margin: 0.02 },
    /**
     * With low eyelids, looking down with the eyes alone can pass that test. A
     * few of the person's own blinks show what shut means for them, and from
     * then on a closure must come close to it. The gap between score and ratio
     * at the peak of a blink was 0.35 to 0.53 for every lid shape tested, and
     * mostly below 0.25 in such a glance. It shrinks as the head tilts down.
     */
    blinkReference: {
      minBlinks: 4,
      keep: 20,
      maxBlinkMs: 450,
      /** Blinks are measured only this close to the neutral angle. */
      maxPitch: 6,
      startShare: 0.7,
      holdShare: 0.6,
      /**
       * Below this, lowered lids are clearly not shut, and count as observed.
       * Beyond the largest tilt the two look too similar, and stay unknown.
       */
      lowered: { share: 0.25, perDegree: 0.015, maxPitch: 15 },
      /** Subtracted from the needed gap for each degree of downward tilt. */
      perDegree: 0.028,
    },
    medianWindow: 3,
    /** A continuous bilateral closure of this length is a strong cue. */
    longClosureMs: 1_800,
    /** Closures at least this long count towards the repeated pattern. */
    slowClosureMs: 650,
    repeatedCount: 3,
    repeatedWindowMs: 35_000,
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
    minFaceHeightPx: 70,
    /** Sustained differences from baseline that need a recalibration. */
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
    historyLimit: 1_000,
  },
} as const;

export type LucidConfig = typeof config;
