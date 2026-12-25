import { config } from '../shared/config';
import { ActiveClock } from '../core/activeClock';
import { blinksHidden, summarizeBlocks } from '../core/blocks';
import { calibrationHint, Calibrator } from '../core/calibration';
import { DrowsinessDetector, type EvidenceRecord, type Reading } from '../core/detector';
import { EyeCheck } from '../core/eyeCheck';
import { PromptPolicy, type Decision } from '../core/promptPolicy';
import { inSession, transition, type SessionEvent, type SessionPhase } from '../core/session';
import { median } from '../core/stats';
import type { Baseline, Cue, FaceSample } from '../core/types';
import type {
  CalibrationStep,
  CameraDevice,
  CameraError,
  Command,
  PauseReason,
  PromptSurface,
  PromptView,
  SessionRecord,
  Settings,
  Snapshot,
} from '../shared/types';

/** Where samples come from. Events carry the token that start() was given. */
export interface CameraPort {
  start(token: number, options: { deviceId: string | null; preview: boolean }): void;
  setPreview(on: boolean): void;
  /** Suspends or resumes inference without closing the camera. */
  setInference(on: boolean): void;
  /** Must release every track, and must be safe to call at any time. */
  stop(): void;
}

export interface SurfacePort {
  /** Whether the user can currently see the main window. */
  mainVisible(): boolean;
  showMain(): void;
  /** Shows the panel without activating it. Returns false if it cannot. */
  showPanel(): boolean;
  /** Grows the panel for Orbit and gives it the keyboard. */
  focusPanelForGame(): void;
  hidePanel(): void;
  notify(title: string, body: string): void;
}

export interface StorePort {
  settings(): Settings;
  updateSettings(patch: Partial<Settings>): void;
  /** Adds the record, or replaces the one with the same id. False if it could not be written. */
  saveRecord(record: SessionRecord): boolean;
  /** Keeps the running session in case the app never gets to end it. */
  saveDraft(record: SessionRecord | null): void;
}

export interface ControllerPorts {
  camera: CameraPort;
  surfaces: SurfacePort;
  store: StorePort;
  /** Monotonic milliseconds. */
  now(): number;
  /** Wall-clock milliseconds, for calendar labels only. */
  wallNow(): number;
  newId(): string;
  onChange(snapshot: Snapshot): void;
  /** Simulated sessions never reach History. */
  simulation: boolean;
}

interface Session {
  id: string;
  startedAt: number;
  clock: ActiveClock;
  evidence: EvidenceRecord;
  policy: PromptPolicy;
  baseline: Baseline | null;
  detector: DrowsinessDetector | null;
  /** Cues wanted for this session. The setting holds the lasting preference. */
  cues: boolean;
  cameraUsed: boolean;
  resets: number;
  pausedAt: number;
  draftAt: number;
}

interface OpenPrompt extends PromptView {
  episodeId: number;
  deadline: number;
}

/**
 * The one authority on session state. The main window, menu bar and panel all
 * send commands here, so there can be only one session, prompt and record.
 *
 * It owns no timers: the host calls tick() while needsTick is true. That keeps
 * every rule testable with a fake clock.
 */
export class SessionController {
  private phase: SessionPhase = 'idle';
  private goal = '';
  private session: Session | null = null;
  private calibration: { step: CalibrationStep; calibrator: Calibrator; enteredAt: number } | null = null;
  private pauseReason: PauseReason | null = null;
  private prompt: OpenPrompt | null = null;
  private game: { token: number; surface: PromptSurface; startedAt: number } | null = null;
  private summary: Snapshot['summary'] = null;
  private writing = false;
  private cameraOpen = false;
  private cameraToken = 0;
  private cameraReady = false;
  private cameraReadyAt = 0;
  private cameraError: CameraError | null = null;
  private cameraTest = false;
  private eyeCheck: EyeCheck | null = null;
  /** Samples collected to confirm that an old baseline still fits. */
  private baselineCheck: FaceSample[] | null = null;
  private baselineCheckSince = 0;
  private baselineStale = false;
  private faceSeenAt = -Infinity;
  private closeNotice = false;
  private counter = 0;
  private lastStatus: Snapshot['camera']['status'] = 'off';

  /** Development diagnostics. */
  onReading: ((reading: Reading, sample: FaceSample) => void) | null = null;
  lastDecision: Decision | null = null;

  constructor(private readonly ports: ControllerPorts) {}

  // Host interface

  get needsTick(): boolean {
    return this.phase === 'calibrating' || this.phase === 'studying' || this.phase === 'playing';
  }

  get hasSession(): boolean {
    return inSession(this.phase);
  }

  /** When a face was last seen or studying last began, in monotonic time. */
  get lastSign(): number {
    return this.faceSeenAt;
  }

  get episodeCount(): number {
    return this.session?.evidence.episodes.length ?? 0;
  }

  snapshot(): Snapshot {
    const now = this.ports.now();
    return {
      phase: this.phase,
      goal: this.goal,
      activeMs: this.session?.clock.elapsed(now) ?? this.summary?.record.activeMs ?? 0,
      clockRunning: this.session?.clock.running ?? false,
      camera: { status: this.cameraStatus(now), error: this.cameraError },
      calibration: this.calibration && {
        step: this.calibration.step,
        progress: this.calibration.calibrator.progress,
        hint: this.calibration.calibrator.hint,
        inSession: this.sessionBegan(now),
      },
      pauseReason: this.pauseReason,
      prompt: this.prompt && {
        id: this.prompt.id,
        kind: this.prompt.kind,
        offer: this.prompt.offer,
        surface: this.prompt.surface,
      },
      game: this.game && { token: this.game.token, surface: this.game.surface },
      summary: this.summary,
      writing: this.writing,
      muted: this.session?.policy.muted ?? false,
      settings: this.ports.store.settings(),
      cameraTest: this.cameraTest,
      eyeCheck: this.cameraTest && this.eyeCheck ? { step: this.eyeCheck.step, hint: this.eyeCheck.hint } : null,
      closeNotice: this.closeNotice,
      simulation: this.ports.simulation,
    };
  }

  tick(): void {
    const now = this.ports.now();
    const { session } = this;
    const discarded = session?.clock.running ? session.clock.tick(now) : 0;
    // The process was suspended, and no event said so. A short stall, such as
    // a menu held open, only corrects the time.
    if (discarded >= config.session.pauseAfterGapMs) return this.pause('system');
    if (discarded > 0) this.changed();
    if (this.prompt && now >= this.prompt.deadline) this.closePrompt();
    if (this.game && now - this.game.startedAt >= config.orbit.watchdogMs) {
      this.finishGame(this.game.token, false);
    }
    if (session && now - session.draftAt >= config.session.draftEveryMs) this.saveDraft(session, now);
    const { calibration } = this;
    if (calibration?.step === 'sampling' && calibration.calibrator.stalled(now)) {
      calibration.step = 'stalled';
      calibration.enteredAt = now;
      this.changed();
    } else if (
      calibration?.step === 'stalled' &&
      now - calibration.enteredAt >= config.calibration.abandonAfterMs
    ) {
      this.failCamera('no-face');
    }
    const status = this.cameraStatus(now);
    if (status !== this.lastStatus) this.changed();
  }

  /** The Mac is locking or going to sleep. */
  systemPause(): void {
    if (this.cameraTest) this.setCameraTest(false);
    this.pause('system');
  }

  /** The main window was closed during a session for the first time. */
  explainClose(): void {
    this.closeNotice = true;
    this.changed();
  }

  /** Quitting keeps an unfinished session, without a progress answer. */
  shutdown(): void {
    if (this.sessionBegan(this.ports.now())) this.end();
    this.stopCamera();
    this.ports.surfaces.hidePanel();
  }

  settingsChanged(): void {
    this.changed();
  }

  handle(command: Command): void {
    switch (command.type) {
      case 'start':
        return this.start();
      case 'set-goal':
        this.goal = command.goal.trim().slice(0, config.session.goalMaxLength);
        return this.changed();
      case 'allow-camera':
        if (this.calibration?.step !== 'consent') return;
        this.ports.store.updateSettings({ cameraExplained: true });
        return this.openForCalibration();
      case 'timer-only':
        return this.continueWithoutCamera();
      case 'retry-camera':
        return this.retryCamera();
      case 'cancel-start':
        return this.cancelStart();
      case 'pause':
        return this.pause('user');
      case 'resume':
        return this.resume();
      case 'end':
        return this.end();
      case 'recalibrate':
        return this.recalibrate();
      case 'set-cues':
        return this.setCues(command.on);
      case 'set-writing':
        this.setWriting(command.on);
        return this.changed();
      case 'set-muted':
        if (!this.session) return;
        this.session.policy.muted = command.on;
        if (command.on) this.closePrompt();
        return this.changed();
      case 'set-sensitivity':
        this.ports.store.updateSettings({ sensitivity: command.value });
        return this.changed();
      case 'set-history':
        this.ports.store.updateSettings({ historyEnabled: command.on });
        if (!command.on) this.ports.store.saveDraft(null);
        return this.changed();
      case 'set-device':
        return this.setDevice(command.id);
      case 'test-camera':
        return this.setCameraTest(command.on);
      case 'prompt-play':
        return this.playGame(command.id);
      case 'prompt-break':
        if (this.prompt?.id !== command.id) return;
        return this.pause('break');
      case 'prompt-dismiss':
        if (this.prompt?.id === command.id) this.closePrompt();
        return;
      case 'prompt-false-alarm':
        return this.falseAlarm(command.id);
      case 'prompt-hold':
        if (this.prompt?.id !== command.id) return;
        this.prompt.deadline = this.ports.now() + config.prompts.menuTimeoutMs;
        return;
      case 'game-finished':
        return this.finishGame(command.token, command.completed);
      case 'answer':
        return this.answer(command.productivity);
      case 'edit-answer':
        if (this.go('edit-answer')) this.changed();
        return;
      case 'done':
        if (!this.go('done')) return;
        this.summary = null;
        this.goal = '';
        return this.changed();
      case 'close-notice-seen':
        this.closeNotice = false;
        if (command.keep) this.ports.store.updateSettings({ closeExplained: true });
        return this.changed();
    }
  }

  // Camera events

  cameraStarted(token: number, devices: CameraDevice[]): void {
    if (token !== this.cameraToken || !this.cameraOpen) return;
    if (!this.cameraReady) this.cameraReadyAt = this.ports.now();
    this.cameraReady = true;
    this.cameraError = null;
    this.ports.store.updateSettings({ devices });
    if (this.calibration?.step === 'starting') {
      this.calibration.step = 'sampling';
      this.calibration.calibrator.begin(this.ports.now());
    }
    this.changed();
  }

  cameraFailed(token: number, error: CameraError): void {
    if (token !== this.cameraToken || !this.cameraOpen) return;
    this.failCamera(error);
  }

  cameraSample(token: number, sample: FaceSample): void {
    if (token !== this.cameraToken || !this.cameraOpen) return;
    if (sample.quality === 'ok') this.faceSeenAt = this.ports.now();
    const { session } = this;
    if (this.phase === 'calibrating') return this.calibrationSample(sample);
    if (this.cameraTest) {
      if (this.eyeCheck?.add(sample)) this.changed();
      return;
    }
    if (this.phase !== 'studying' || !session?.detector || !session.baseline) return;
    if (this.baselineCheck) return this.checkBaseline(sample, session.baseline);
    if (this.baselineStale) return;

    // The detector works in active time, so pauses and games do not exist to it.
    const now = this.ports.now();
    const age = Math.max(0, now - sample.t);
    const t = session.clock.elapsed(now) - age;
    if (t < 0) return;
    const { reading, cues } = session.detector.step({ ...sample, t });
    this.onReading?.(reading, sample);
    for (const cue of cues) this.consider(cue);
    if (this.cameraStatus(now) !== this.lastStatus) this.changed();
  }

  // Session flow

  private go(event: SessionEvent): boolean {
    const next = transition(this.phase, event);
    if (next === null) return false;
    this.phase = next;
    return true;
  }

  private sessionBegan(now: number): boolean {
    if (this.phase === 'studying' || this.phase === 'playing') return true;
    return this.hasSession && (this.session?.clock.elapsed(now) ?? 0) > 0;
  }

  private start(): void {
    if (this.phase !== 'idle') return;
    if (this.cameraTest) this.setCameraTest(false);
    const settings = this.ports.store.settings();
    this.session = {
      id: this.ports.newId(),
      startedAt: this.ports.wallNow(),
      clock: new ActiveClock(),
      evidence: { episodes: [], observed: [], blinks: 0, litMs: 0 },
      policy: new PromptPolicy(),
      baseline: null,
      detector: null,
      cues: settings.cameraCues,
      cameraUsed: false,
      resets: 0,
      pausedAt: 0,
      draftAt: this.ports.now(),
    };
    this.cameraError = null;
    this.baselineStale = false;
    if (!settings.cameraCues) {
      this.go('start-timer-only');
      this.study();
      return;
    }
    this.go('start-with-camera');
    if (settings.cameraExplained) this.openForCalibration();
    else this.askForConsent();
  }

  /** Enters studying. The phase has already changed. */
  private study(): void {
    this.calibration = null;
    this.pauseReason = null;
    const now = this.ports.now();
    this.faceSeenAt = now;
    this.session?.clock.start(now);
    this.changed();
  }

  private cancelStart(): void {
    if (this.phase !== 'calibrating' || this.sessionBegan(this.ports.now())) return;
    this.stopCamera();
    this.go('cancel-start');
    this.calibration = null;
    this.session = null;
    this.changed();
  }

  private continueWithoutCamera(): void {
    if (this.phase !== 'calibrating' || !this.session) return;
    // Declining at the privacy question is a preference, so remember it.
    if (this.calibration?.step === 'consent') this.ports.store.updateSettings({ cameraCues: false });
    this.stopCamera();
    this.session.cues = false;
    this.go('start-timer-only');
    this.study();
  }

  private pause(reason: PauseReason): void {
    if (!this.session || !transition(this.phase, 'pause')) return;
    const now = this.ports.now();
    this.session.clock.stop(now);
    this.session.pausedAt = now;
    this.leaveStudy();
    this.go('pause');
    this.pauseReason = reason;
    this.saveDraft(this.session, now);
    this.changed();
  }

  /** Shared cleanup for pausing and ending. Later callbacks find nothing. */
  private leaveStudy(): void {
    this.stopCamera();
    this.session?.detector?.reset();
    this.closePrompt();
    this.game = null;
    this.calibration = null;
    this.baselineCheck = null;
    this.ports.surfaces.hidePanel();
  }

  private resume(): void {
    const { session } = this;
    if (this.phase !== 'paused' || !session) return;
    session.cues &&= this.ports.store.settings().cameraCues;
    this.pauseReason = null;
    if (!session.cues) {
      this.go('resume');
      return this.study();
    }
    const age = this.ports.now() - session.pausedAt;
    const reusable = session.baseline && !this.baselineStale && age <= config.calibration.baselineMaxAgeMs;
    if (!reusable) {
      this.go('resume-with-calibration');
      if (this.ports.store.settings().cameraExplained) return this.openForCalibration();
      return this.askForConsent();
    }
    this.go('resume');
    this.baselineCheck = [];
    this.baselineCheckSince = this.ports.now();
    this.startCamera(false);
    this.study();
  }

  private end(): void {
    const { session } = this;
    if (!session || !this.hasSession) return;
    const now = this.ports.now();
    if (!this.sessionBegan(now)) {
      // Nothing was studied, so there is nothing to review.
      if (this.phase === 'paused') this.go('resume-with-calibration');
      return this.cancelStart();
    }
    session.clock.stop(now);
    this.leaveStudy();
    this.go('end');

    const record = this.recordOf(session, now);
    const saved = this.worthSaving(record);
    this.summary = { record, saved, failed: false };
    // Saved before the question, so quitting here loses only the answer.
    if (saved) this.saveSummary();
    else this.ports.store.saveDraft(null);
    this.session = null;
    this.pauseReason = null;
    this.cameraError = null;
    this.setWriting(false);
    this.ports.surfaces.showMain();
    this.changed();
  }

  private recordOf(session: Session, now: number): SessionRecord {
    const activeMs = session.clock.elapsed(now);
    const { observed, episodes } = session.evidence;
    const real = episodes.filter((e) => !e.invalidated);
    return {
      schema: 1,
      id: session.id,
      startedAt: session.startedAt,
      endedAt: this.ports.wallNow(),
      goal: this.goal,
      activeMs,
      ...summarizeBlocks(activeMs, blinksHidden(session.evidence) ? [] : observed, episodes),
      cameraUsed: session.cameraUsed,
      cueTimes: real.map((e) => e.intervals[0]!.start),
      resets: session.resets,
      productivity: null,
    };
  }

  /** If the disk is full, the draft stays, and is read when Lucid next starts. */
  private saveSummary(): void {
    const { record } = this.summary!;
    const failed = !this.ports.store.saveRecord(record);
    this.ports.store.saveDraft(failed ? record : null);
    this.summary = { ...this.summary!, failed };
  }

  private worthSaving(record: SessionRecord): boolean {
    return (
      !this.ports.simulation &&
      this.ports.store.settings().historyEnabled &&
      record.activeMs >= config.session.minSavedMs
    );
  }

  private saveDraft(session: Session, now: number): void {
    session.draftAt = now;
    const record = this.recordOf(session, now);
    if (this.worthSaving(record)) this.ports.store.saveDraft(record);
  }

  private answer(productivity: number | null): void {
    if (!this.summary || !this.go('answered')) return;
    this.summary = { ...this.summary, record: { ...this.summary.record, productivity } };
    if (this.summary.saved) this.saveSummary();
    this.changed();
  }

  /** History changed the record on the summary screen, or removed it. */
  recordChanged(id: string, productivity: number | null | undefined): void {
    if (this.summary?.record.id !== id) return;
    if (productivity === undefined && this.summary.failed) this.ports.store.saveDraft(null);
    this.summary =
      productivity === undefined
        ? { ...this.summary, saved: false, failed: false }
        : { ...this.summary, record: { ...this.summary.record, productivity } };
    this.changed();
  }

  // Camera lifecycle

  private startCamera(preview: boolean): void {
    this.stopCamera();
    this.cameraOpen = true;
    this.cameraReady = false;
    this.cameraError = null;
    this.cameraToken = ++this.counter;
    const { deviceId } = this.ports.store.settings();
    this.ports.camera.start(this.cameraToken, { deviceId, preview });
  }

  private stopCamera(): void {
    this.cameraOpen = false;
    this.cameraReady = false;
    this.cameraToken = ++this.counter;
    this.ports.camera.stop();
  }

  private askForConsent(): void {
    this.enterCalibration('consent');
    this.changed();
  }

  private openForCalibration(): void {
    this.enterCalibration('starting');
    this.startCamera(true);
    this.changed();
  }

  /**
   * Calibration always follows a choice the user just made, perhaps in the menu
   * bar. It needs them to see the window, so this may bring it forward.
   */
  private enterCalibration(step: CalibrationStep): void {
    this.calibration = { step, calibrator: new Calibrator(), enteredAt: this.ports.now() };
    if (!this.ports.surfaces.mainVisible()) this.ports.surfaces.showMain();
  }

  private retryCamera(): void {
    if (this.phase === 'studying') return this.recalibrate();
    if (this.phase !== 'calibrating' || !this.calibration || this.calibration.step === 'consent') return;
    if (this.calibration.step === 'stalled' && this.cameraReady) {
      const now = this.ports.now();
      this.calibration = { step: 'sampling', calibrator: new Calibrator(), enteredAt: now };
      this.calibration.calibrator.begin(now);
      return this.changed();
    }
    this.openForCalibration();
  }

  private recalibrate(): void {
    const { session } = this;
    if (!session) return;
    if (this.phase === 'paused') {
      session.baseline = null;
      session.cues = true;
      return;
    }
    if (this.phase !== 'studying') return;
    session.clock.stop(this.ports.now());
    session.detector?.reset();
    session.cues = true;
    this.closePrompt();
    this.baselineCheck = null;
    this.go('calibrate');
    if (this.ports.store.settings().cameraExplained) return this.openForCalibration();
    this.askForConsent();
  }

  private calibrationSample(sample: FaceSample): void {
    const { calibration, session } = this;
    if (!calibration || calibration.step !== 'sampling' || !session) return;
    const result = calibration.calibrator.add(sample);
    if (result?.ok) {
      session.baseline = result.baseline;
      session.detector = new DrowsinessDetector(result.baseline, session.evidence);
      session.detector.setWriting(this.writing);
      session.cameraUsed = true;
      this.baselineStale = false;
      this.baselineCheck = null;
      this.ports.camera.setPreview(false);
      this.go('camera-ready');
      return this.study();
    }
    this.changed();
  }

  /**
   * After a pause, a few frames confirm that the old baseline still fits. It is
   * never adjusted silently: if it does not fit, cues wait for a recalibration.
   */
  private checkBaseline(sample: FaceSample, baseline: Baseline): void {
    if (!this.baselineCheck || calibrationHint(sample) !== 'look-at-screen') return;
    this.baselineCheck.push(sample);
    const seen = this.baselineCheck;
    if (seen.length < config.calibration.checkSamples) return;
    this.baselineCheck = null;
    const mid = (pick: (s: FaceSample) => number): number => median(seen.map(pick));
    const scale = mid((s) => s.faceHeight) / baseline.faceHeight;
    this.baselineStale =
      mid((s) => s.earLeft) / baseline.earLeft < config.calibration.checkMinRatio ||
      mid((s) => s.earRight) / baseline.earRight < config.calibration.checkMinRatio ||
      scale < config.quality.viewScaleMin ||
      scale > config.quality.viewScaleMax;
    this.changed();
  }

  private failCamera(error: CameraError): void {
    this.stopCamera();
    this.cameraError = error;
    if (this.cameraTest) this.cameraTest = false;
    if (this.calibration) this.calibration.step = 'failed';
    else if (this.session) {
      this.session.cues = false;
      this.session.detector?.reset();
      this.baselineCheck = null;
    }
    this.changed();
  }

  private setCues(on: boolean): void {
    this.ports.store.updateSettings({ cameraCues: on });
    const { session } = this;
    if (on) {
      if (this.phase === 'studying' && session && !this.cameraOpen) return this.recalibrate();
      if (session) session.cues = true;
      this.cameraError = null;
      return this.changed();
    }
    if (this.phase === 'calibrating') return this.continueWithoutCamera();
    if (this.cameraTest) return this.setCameraTest(false);
    if (session) {
      session.cues = false;
      session.detector?.reset();
      this.closePrompt();
    }
    this.baselineCheck = null;
    this.cameraError = null;
    this.stopCamera();
    this.changed();
  }

  private setDevice(id: string | null): void {
    if (id === this.ports.store.settings().deviceId) return;
    this.ports.store.updateSettings({ deviceId: id });
    if (this.session) this.session.baseline = null;
    // A different camera sees a different face, so the baseline must be redone.
    if (this.phase === 'studying' && this.cameraOpen) return this.recalibrate();
    if (this.phase === 'calibrating' && this.calibration?.step !== 'consent') return this.openForCalibration();
    if (this.cameraTest) {
      this.eyeCheck = new EyeCheck();
      this.startCamera(true);
    }
    this.changed();
  }

  private setCameraTest(on: boolean): void {
    if (on === this.cameraTest) return;
    if (on && this.phase !== 'idle' && this.phase !== 'complete') return;
    this.cameraTest = on;
    this.eyeCheck = on ? new EyeCheck() : null;
    if (on) {
      this.ports.store.updateSettings({ cameraExplained: true });
      this.startCamera(true);
    } else {
      this.stopCamera();
    }
    this.changed();
  }

  private cameraStatus(now: number): Snapshot['camera']['status'] {
    if (!this.cameraOpen) return this.cameraError ? 'failed' : 'off';
    if (!this.cameraReady) return 'starting';
    if (this.phase !== 'studying' || !this.session?.detector) return 'settling';
    if (this.baselineStale) return 'view-changed';
    if (this.baselineCheck) {
      // The camera takes a moment to open, so allow for that too.
      const waited = now - Math.max(this.baselineCheckSince, this.cameraReadyAt);
      return waited > config.quality.unclearAfterMs + config.quality.settleMs ? 'unclear' : 'settling';
    }
    return this.session.detector.status(this.session.clock.elapsed(now));
  }

  // Prompts and the game

  private consider(cue: Cue): void {
    const { session } = this;
    if (!session) return;
    const now = this.ports.now();
    const activeMs = session.clock.elapsed(now);
    const decision = session.policy.evaluate(cue, {
      studying: this.phase === 'studying',
      promptOpen: this.prompt !== null,
      activeMs,
      now,
      sensitivity: this.ports.store.settings().sensitivity,
      writing: this.writing,
    });
    this.lastDecision = decision;
    if (!decision.show) return;

    let surface: PromptSurface = 'main';
    if (!this.ports.surfaces.mainVisible()) {
      surface = this.ports.surfaces.showPanel() ? 'panel' : 'notification';
    }
    this.prompt = {
      id: ++this.counter,
      episodeId: cue.episodeId,
      kind: cue.kind,
      offer: decision.offer,
      surface,
      deadline: now + config.prompts.timeoutMs,
    };
    session.policy.shown(activeMs, now);
    if (surface === 'notification') {
      const body = decision.offer === 'break' ? 'A real break may help more.' : 'Open Lucid for a short game or a break.';
      this.ports.surfaces.notify('Quick reset?', body);
    }
    this.changed();
  }

  private closePrompt(): void {
    if (!this.prompt) return;
    const { surface } = this.prompt;
    this.prompt = null;
    this.session?.policy.closed(this.session.clock.elapsed(this.ports.now()));
    if (surface === 'panel' && !this.game) this.ports.surfaces.hidePanel();
    this.changed();
  }

  /** The corner card's page has crashed, along with the prompt or game on it. */
  panelLost(): void {
    if (this.prompt?.surface === 'panel') this.closePrompt();
    if (this.game?.surface === 'panel') this.finishGame(this.game.token, false);
  }

  private playGame(id: number): void {
    const { prompt, session } = this;
    if (!session || prompt?.id !== id || prompt.offer !== 'reset' || !this.go('play')) return;
    const now = this.ports.now();
    session.clock.stop(now);
    session.detector?.reset();
    this.ports.camera.setInference(false);
    this.game = { token: ++this.counter, surface: prompt.surface, startedAt: now };
    this.closePrompt();
    if (this.game.surface === 'panel') this.ports.surfaces.focusPanelForGame();
    this.changed();
  }

  private finishGame(token: number, completed: boolean): void {
    const { session, game } = this;
    // A late callback finds another token or phase, and does nothing.
    if (!session || game?.token !== token || !this.go('game-over')) return;
    const now = this.ports.now();
    this.game = null;
    if (completed) {
      session.resets += 1;
      session.policy.resetCompleted(session.clock.elapsed(now));
    }
    if (game.surface === 'panel') this.ports.surfaces.hidePanel();
    if (this.cameraOpen) this.ports.camera.setInference(true);
    this.study();
    // Another camera was chosen meanwhile.
    if (this.cameraOpen && !session.baseline) this.recalibrate();
  }

  private falseAlarm(id: number): void {
    const { prompt, session } = this;
    if (!session || prompt?.id !== id) return;
    session.detector?.invalidate(prompt.episodeId);
    session.policy.falseAlarm(session.clock.elapsed(this.ports.now()));
    this.closePrompt();
  }

  private setWriting(on: boolean): void {
    this.writing = on;
    this.session?.detector?.setWriting(on);
  }

  private changed(): void {
    this.lastStatus = this.cameraStatus(this.ports.now());
    this.ports.onChange(this.snapshot());
  }
}
