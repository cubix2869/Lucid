import { config } from '../shared/config';
import { median } from './stats';
import type { Baseline, Cue, CueKind, Episode, FaceSample, Interval, Sensitivity } from './types';

/**
 * Turns a stream of per-frame numbers into episodes and cues.
 *
 * The detector is deterministic and knows nothing about the UI or prompts. It
 * only ever acts on time that it observed: a gap, a freeze or a missing face is
 * unknown and never extends a closure.
 */

export type UnusableReason =
  | 'no-face'
  | 'poor-light'
  | 'frozen'
  | 'too-small'
  | 'turned-away'
  | 'angled'
  | 'jump'
  | 'lids-lowered'
  | 'view-changed';

export interface Reading {
  t: number;
  usable: boolean;
  reason: UnusableReason | null;
  /** Eye openness relative to baseline, median filtered. 1 is normally open. */
  ratioLeft: number;
  ratioRight: number;
  /** Degrees below the neutral head angle. */
  pitchDown: number;
  /** Downward movement as a fraction of the baseline face height. */
  drop: number;
  closed: boolean;
  /** Lids low over open eyes, as in reading low on the page. */
  lowered: boolean;
}

export type TrackingStatus = 'settling' | 'watching' | 'unclear' | 'view-changed';

/** What a session keeps for scoring. Numbers and times only. */
export interface EvidenceRecord {
  /** All confirmed episodes, including invalidated ones. */
  episodes: Episode[];
  /** Merged stretches of valid observation, for coverage. */
  observed: Interval[];
  /** How often the lids were seen to shut, however briefly. */
  blinks: number;
  /** Observed time in enough light to see a blink. */
  litMs: number;
}

interface Closure extends Interval {
  /** Evidence is only used when tracking was stable as the closure began. */
  counts: boolean;
  /** Both eyes had opened since the closure before, so it can count as another one. */
  distinct: boolean;
  standardCue: boolean;
  quietCue: boolean;
}

/** Where the head pointed. */
interface Aim {
  t: number;
  pitch: number;
  yaw: number;
}

interface Slump {
  start: number;
  last: number;
  cued: boolean;
}

const { eye, posture, quality, prompts } = config;

export class DrowsinessDetector {
  readonly episodes: Episode[];
  readonly observed: Interval[];
  writing = false;

  private windowLeft: number[] = [];
  private windowRight: number[] = [];
  private windowBlink: number[] = [];
  private windowLook: number[] = [];
  private previous: FaceSample | null = null;
  private lastTime = -Infinity;
  private lastUsable: number | null = null;
  /** The last frame that showed the head's position, with or without the eyes. */
  private lastPlaced: number | null = null;
  private usableSince: number | null = null;
  private settled = false;
  private mustReopen = true;
  /** The last closure ended with the eyes only half open. */
  private halfOpened = false;
  private openSince: number | null = null;
  private closure: Closure | null = null;
  private blinking = false;
  private slowForStandard: Interval[] = [];
  private slowForQuiet: Interval[] = [];
  private lastSlow: Interval | null = null;
  private slump: Slump | null = null;
  private episode: Episode | null = null;
  private quietCueFor: number | null = null;
  private viewDiffersSince: number | null = null;
  private aims: Aim[] = [];
  /** The head's aim just before the lids came down, and when they did. */
  private lidsDown: Aim | null = null;
  /** The aim that a glance left, for as long as it lasts. */
  private glance: Aim | null = null;
  private wideSince: number | null = null;
  private nextId: number;
  private startedAt: number | null = null;

  /** Pass the same record to a new detector to continue after recalibration. */
  constructor(
    private readonly baseline: Baseline,
    private readonly record: EvidenceRecord = { episodes: [], observed: [], blinks: 0, litMs: 0 },
  ) {
    this.episodes = record.episodes;
    this.observed = record.observed;
    this.nextId = this.episodes.length + 1;
  }

  /** Forget all pending evidence, for a pause or a game. Records remain. */
  reset(): void {
    this.breakRun();
    this.clearEvidence();
    this.previous = null;
    this.lastTime = -Infinity;
    this.lastUsable = null;
    this.lastPlaced = null;
    this.usableSince = null;
    this.startedAt = null;
    this.settled = false;
    this.mustReopen = true;
    this.halfOpened = false;
    this.openSince = null;
    this.episode = null;
    this.viewDiffersSince = null;
    this.aims = [];
    this.lidsDown = null;
    this.glance = null;
    this.wideSince = null;
  }

  /** Remove a false alarm from scoring. */
  invalidate(episodeId: number): void {
    const found = this.episodes.find((e) => e.id === episodeId);
    if (found) found.invalidated = true;
  }

  setWriting(on: boolean): void {
    this.writing = on;
    this.slump = null;
  }

  status(now: number): TrackingStatus {
    if (this.viewChanged(now)) return 'view-changed';
    const reference = this.lastUsable ?? this.startedAt ?? now;
    if (now - reference > quality.unclearAfterMs) return 'unclear';
    return this.settled ? 'watching' : 'settling';
  }

  step(sample: FaceSample): { reading: Reading; cues: Cue[] } {
    const cues: Cue[] = [];
    const reading = this.read(sample);
    // Late or repeated timestamps carry no new time.
    if (sample.t <= this.lastTime) return { reading: { ...reading, usable: false }, cues };
    this.lastTime = sample.t;
    this.startedAt ??= sample.t;
    const { t } = sample;

    const gap = this.lastUsable === null ? Infinity : t - this.lastUsable;
    // A steep or unclear angle hides the eyes, but still shows where the head is.
    const placed =
      reading.usable ||
      reading.reason === 'lids-lowered' ||
      (reading.reason === 'angled' && reading.pitchDown > 0);
    if (gap > quality.maxGapMs) {
      if (placed) this.keepSupport();
      this.breakRun();
    }
    if (gap > quality.unsettleAfterMs || reading.reason === 'jump') this.unsettle();
    if (this.lastPlaced === null || t - this.lastPlaced > quality.clearEvidenceAfterMs) this.clearEvidence();
    if (placed) this.lastPlaced = t;
    if (this.slump && t - this.slump.last > posture.gapToleranceMs) this.slump = null;
    if (!reading.usable) {
      if (placed) this.trackPosture(reading, cues);
      return { reading, cues };
    }

    if (gap <= quality.maxGapMs) {
      this.extendObserved(this.lastUsable!, t);
      if (!sample.dim) this.record.litMs += gap;
    }
    this.lastUsable = t;
    this.usableSince ??= t;
    if (t - this.usableSince >= quality.settleMs) this.settled = true;

    this.trackEyes(reading, cues);
    this.trackPosture(reading, cues);
    this.trackRearm(reading);
    reading.closed = this.closure !== null;
    return { reading, cues };
  }

  // Reading one frame

  private read(s: FaceSample): Reading {
    const { baseline } = this;
    const reading: Reading = {
      t: s.t,
      usable: false,
      reason: null,
      ratioLeft: NaN,
      ratioRight: NaN,
      pitchDown: s.pitch - baseline.pitch,
      drop: (s.centerY - baseline.centerY) / baseline.faceHeight,
      closed: false,
      lowered: false,
    };
    const previous = this.previous;
    const reject = (reason: UnusableReason): Reading => {
      this.windowLeft = [];
      this.windowRight = [];
      this.windowBlink = [];
      this.windowLook = [];
      return { ...reading, reason };
    };

    if (s.quality !== 'ok') {
      this.previous = null;
      return reject(s.quality);
    }
    this.previous = s;
    const values = [s.earLeft, s.earRight, s.pitch, s.yaw, s.faceHeight, s.centerX, s.centerY];
    if (!values.every(Number.isFinite)) return reject('no-face');
    if (s.faceHeight < quality.minFaceHeightPx) return reject('too-small');

    if (previous && s.t - previous.t <= quality.maxGapMs) {
      const moved = Math.hypot(s.centerX - previous.centerX, s.centerY - previous.centerY);
      const scaled = Math.abs(s.faceHeight / previous.faceHeight - 1);
      if (
        moved > quality.jumpFaceHeights * previous.faceHeight ||
        scaled > quality.jumpScale ||
        Math.abs(s.yaw - previous.yaw) > quality.jumpYaw
      ) {
        return reject('jump');
      }
    }

    this.updateView(s);
    if (this.viewDiffersSince !== null) return reject('view-changed');
    if (Math.abs(s.yaw) > quality.maxYaw) return reject('turned-away');
    const maxDown = this.writing ? quality.writingMaxPitchDown : quality.maxPitchDown;
    if (reading.pitchDown > maxDown || reading.pitchDown < -quality.maxPitchUp) return reject('angled');

    this.countBlink(s);

    const push = (window: number[], value: number): number => {
      window.push(value);
      if (window.length > eye.medianWindow) window.shift();
      return median(window);
    };
    reading.ratioLeft = push(this.windowLeft, s.earLeft / baseline.earLeft);
    reading.ratioRight = push(this.windowRight, s.earRight / baseline.earRight);

    const blink = push(this.windowBlink, (s.blinkLeft + s.blinkRight) / 2);
    const lookDown = push(this.windowLook, s.lookDown);

    // Lowered lids without the model's agreement are most likely a glance down.
    const widest = Math.max(reading.ratioLeft, reading.ratioRight);
    const lidsLow = widest < (this.closure ? eye.openAbove : eye.closeBelow);
    this.trackGlance(s, lidsLow, widest);
    const gap = blink - widest;
    const shut = reading.pitchDown <= eye.shutLevel.maxPitch ? eye.shutLevel : eye.shut;
    const { shut: certain } = eye.glance;
    const looksShut =
      gap >= (this.closure ? shut.hold : shut.start) &&
      lookDown >= eye.shutMinLookDown &&
      (!this.glance || gap + lookDown >= (this.closure ? certain.hold : certain.start));
    if (lidsLow && !looksShut) {
      // A closure survives a flicker as unknown time, but no longer than maxGapMs.
      const clearlyOpen =
        !this.closure && gap <= eye.lowered.below && reading.pitchDown <= eye.lowered.maxPitch;
      if (!clearlyOpen) return { ...reading, reason: 'lids-lowered' };
      reading.lowered = true;
    }
    reading.usable = true;
    return reading;
  }

  /**
   * To look at something lower, people move the head as the lids come down. As
   * eyes fall shut, the head stays where it was, or sinks later.
   */
  private trackGlance(s: FaceSample, lidsLow: boolean, widest: number): void {
    const { onsetMs, pitch, yaw, backPitch, backYaw } = eye.glance;
    const moved = (from: Aim): Aim => ({ t: s.t - from.t, pitch: s.pitch - from.pitch, yaw: Math.abs(s.yaw - from.yaw) });
    if (!lidsLow) this.lidsDown = null;
    else if (!this.lidsDown) {
      const before = this.aims.filter((a) => s.t - a.t >= 200);
      const steady = before.length > 0 ? before : [s];
      this.lidsDown = { t: s.t, pitch: median(steady.map((a) => a.pitch)), yaw: median(steady.map((a) => a.yaw)) };
    }
    this.aims = [...this.aims.filter((a) => s.t - a.t < onsetMs + 200), { t: s.t, pitch: s.pitch, yaw: s.yaw }];

    if (this.lidsDown && !this.glance) {
      const since = moved(this.lidsDown);
      if (since.t <= onsetMs && (since.pitch >= pitch || since.yaw >= yaw)) this.glance = this.lidsDown;
    }
    if (widest <= eye.openAbove) this.wideSince = null;
    else this.wideSince ??= s.t;
    if (!this.glance) return;
    const from = moved(this.glance);
    const back = from.pitch < backPitch && from.yaw < backYaw;
    // Eyes that stay wide open in the new position show that it is simply a new position.
    if (back || (this.wideSince !== null && s.t - this.wideSince >= quality.rearmMs)) this.glance = null;
  }

  /** Blinks last a frame or two, so this looks at frames before the median. */
  private countBlink(s: FaceSample): void {
    const widest = Math.max(s.earLeft / this.baseline.earLeft, s.earRight / this.baseline.earRight);
    if (this.blinking) this.blinking = widest <= eye.openAbove;
    else if ((s.blinkLeft + s.blinkRight) / 2 - widest >= config.score.blinks.gap) {
      this.blinking = true;
      this.record.blinks++;
    }
  }

  private updateView(s: FaceSample): void {
    const scale = s.faceHeight / this.baseline.faceHeight;
    const shift = Math.abs(s.centerX - this.baseline.centerX) / this.baseline.faceHeight;
    const differs =
      scale < quality.viewScaleMin || scale > quality.viewScaleMax || shift > quality.viewShiftFaceHeights;
    if (!differs) this.viewDiffersSince = null;
    else this.viewDiffersSince ??= s.t;
  }

  private viewChanged(now: number): boolean {
    return this.viewDiffersSince !== null && now - this.viewDiffersSince >= quality.viewChangeSustainMs;
  }

  // Eyes

  private trackEyes(r: Reading, cues: Cue[]): void {
    if (r.lowered) {
      // Neither shut nor confirmed open. A blink that led here was no closure.
      this.closure = null;
      this.openSince = null;
      return;
    }
    const bothClosed = r.ratioLeft < eye.closeBelow && r.ratioRight < eye.closeBelow;
    const anyOpen = r.ratioLeft > eye.openAbove || r.ratioRight > eye.openAbove;
    const bothOpen = r.ratioLeft > eye.openAbove && r.ratioRight > eye.openAbove;

    if (this.closure) {
      if (!anyOpen) {
        this.closure.end = r.t;
        this.growClosure(this.closure, r.t, cues);
      } else {
        this.finishClosure(this.closure, r.t, cues);
        this.closure = null;
        this.mustReopen = !bothOpen;
        this.halfOpened = !bothOpen;
      }
    } else if (bothClosed && (!this.mustReopen || this.halfOpened)) {
      this.closure = {
        start: r.t,
        end: r.t,
        counts: this.settled,
        distinct: !this.mustReopen,
        standardCue: false,
        quietCue: false,
      };
    } else if (bothOpen) {
      this.mustReopen = false;
      this.halfOpened = false;
    }
    if (bothOpen) this.openSince ??= r.t;
    else this.openSince = null;
  }

  /** Called on every frame of a continuing closure. */
  private growClosure(run: Closure, t: number, cues: Cue[]): void {
    if (!run.counts) return;
    const duration = run.end - run.start;
    if (!run.standardCue && duration >= eye.longClosureMs) {
      run.standardCue = true;
      this.confirm('long-closure', { start: run.start, end: run.end }, 'standard', t, cues);
    }
    if (!run.quietCue && duration >= prompts.quiet.longClosureMs) {
      run.quietCue = true;
      this.confirm('long-closure', { start: run.start, end: run.end }, 'quiet', t, cues);
    }
    if (run.standardCue) this.stretchEpisode(run);
  }

  /** Called when an eye has reopened. Only now does a closure become "distinct". */
  private finishClosure(run: Closure, t: number, cues: Cue[]): void {
    const interval = { start: run.start, end: run.end };
    if (!run.counts || run.end - run.start < eye.slowClosureMs) return;
    this.lastSlow = interval;
    if (!run.distinct) return;
    const recent = (list: Interval[]): Interval[] =>
      [...list, interval].filter((i) => t - i.start <= eye.repeatedWindowMs);

    if (!run.standardCue) {
      this.slowForStandard = recent(this.slowForStandard);
      if (this.slowForStandard.length >= eye.repeatedCount) {
        this.slowForStandard = [];
        this.confirm('repeated-closures', interval, 'standard', t, cues);
      }
    }
    if (!run.quietCue) {
      this.slowForQuiet = recent(this.slowForQuiet);
      if (this.slowForQuiet.length >= prompts.quiet.repeatedCount) {
        this.slowForQuiet = [];
        this.confirm('repeated-closures', interval, 'quiet', t, cues);
      }
    }
  }

  // Head position

  /** The head sank and hid a slow closure. What was seen of it can support a dip. */
  private keepSupport(): void {
    const run = this.closure;
    if (run?.counts && run.end - run.start >= eye.slowClosureMs) this.lastSlow = { start: run.start, end: run.end };
  }

  private trackPosture(r: Reading, cues: Cue[]): void {
    if (this.writing) return;
    const down = r.drop >= posture.dropFraction && r.pitchDown >= posture.pitchDown;
    if (!down) {
      // A reading that is clearly back up ends the slump at once.
      this.slump = null;
      return;
    }
    if (this.slump) this.slump.last = r.t;
    else this.slump = { start: r.t, last: r.t, cued: false };
    if (this.slump.cued || r.t - this.slump.start < posture.sustainMs) return;

    // A head dip alone stays silent. It needs a recent slow closure.
    const running = this.closure;
    const support =
      running?.counts && running.end - running.start >= eye.slowClosureMs
        ? { start: running.start, end: running.end }
        : this.lastSlow;
    if (!support || r.t - support.end > posture.supportWindowMs) return;
    this.slump.cued = true;
    const overlap = { start: Math.max(support.start, this.slump.start), end: support.end };
    this.confirm('head-dip', overlap.end > overlap.start ? overlap : support, 'standard', r.t, cues);
  }

  // Episodes

  /**
   * Standard evidence opens or joins an episode, and only a new episode sends a
   * cue. Quiet evidence is a stricter reading of what the standard level has
   * already recorded, so it sends its own cue but never adds a second episode.
   */
  private confirm(kind: CueKind, interval: Interval, level: Sensitivity, t: number, cues: Cue[]): void {
    if (level === 'quiet') {
      const recorded = this.episode ?? this.episodes[this.episodes.length - 1];
      if (!recorded || this.quietCueFor === recorded.id) return;
      this.quietCueFor = recorded.id;
      cues.push({ episodeId: recorded.id, kind, level, t });
      return;
    }
    if (!this.episode) {
      this.episode = { id: this.nextId++, kind, intervals: [], invalidated: false };
      this.episodes.push(this.episode);
      cues.push({ episodeId: this.episode.id, kind, level, t });
    }
    this.addInterval(this.episode, interval);
  }

  private stretchEpisode(run: Closure): void {
    if (this.episode) this.addInterval(this.episode, { start: run.start, end: run.end });
  }

  private addInterval(episode: Episode, interval: Interval): void {
    const same = episode.intervals.find((i) => i.start === interval.start);
    if (same) same.end = Math.max(same.end, interval.end);
    else episode.intervals.push({ ...interval });
  }

  private trackRearm(r: Reading): void {
    const steady =
      this.settled && !this.slump && this.openSince !== null && r.t - this.openSince >= quality.rearmMs;
    if (steady) this.episode = null;
  }

  // Tracking loss

  /** Ends a closure at the last frame that showed it, without counting it. */
  private breakRun(): void {
    this.closure = null;
    this.openSince = null;
    this.usableSince = null;
    this.windowLeft = [];
    this.windowRight = [];
    this.windowBlink = [];
    this.windowLook = [];
  }

  private unsettle(): void {
    this.breakRun();
    this.settled = false;
  }

  private clearEvidence(): void {
    this.slowForStandard = [];
    this.slowForQuiet = [];
    this.lastSlow = null;
    this.slump = null;
  }

  private extendObserved(from: number, to: number): void {
    const last = this.observed[this.observed.length - 1];
    if (last && last.end === from) last.end = to;
    else this.observed.push({ start: from, end: to });
  }
}
