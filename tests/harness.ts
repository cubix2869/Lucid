import { closedPose, poseToSample, restingPose, type Pose } from '../src/core/simulation';
import { SessionController, type ControllerPorts } from '../src/main/controller';
import { config } from '../src/shared/config';
import { defaultSettings, type Command, type SessionRecord, type Settings, type Snapshot } from '../src/shared/types';

/** Runs the real controller against a fake clock, camera, windows and store. */
export class Harness {
  now = 1_000;
  settings: Settings = { ...defaultSettings, cameraExplained: true };
  records = new Map<string, SessionRecord>();
  saves = 0;
  diskFull = false;
  draft: SessionRecord | null = null;
  camera = { open: false, token: 0, starts: 0, inference: true, preview: false };
  mainVisible = false;
  panelWorks = true;
  panel: 'hidden' | 'prompt' | 'game' = 'hidden';
  notifications = 0;
  /** The last state that was sent to the windows. */
  shown: Snapshot | null = null;
  controller: SessionController;

  constructor(options: { settings?: Partial<Settings>; simulation?: boolean } = {}) {
    Object.assign(this.settings, options.settings);
    let id = 0;
    const ports: ControllerPorts = {
      camera: {
        start: (token, { preview }) => {
          Object.assign(this.camera, { open: true, token, preview, inference: true });
          this.camera.starts++;
        },
        setPreview: (on) => void (this.camera.preview = on),
        setInference: (on) => void (this.camera.inference = on),
        stop: () => Object.assign(this.camera, { open: false, preview: false }),
      },
      surfaces: {
        mainVisible: () => this.mainVisible,
        showMain: () => void (this.mainVisible = true),
        showPanel: () => {
          if (this.panelWorks) this.panel = 'prompt';
          return this.panelWorks;
        },
        focusPanelForGame: () => void (this.panel = 'game'),
        hidePanel: () => void (this.panel = 'hidden'),
        notify: () => void this.notifications++,
      },
      store: {
        settings: () => this.settings,
        updateSettings: (patch) => void (this.settings = { ...this.settings, ...patch }),
        saveRecord: (r) => {
          this.saves++;
          if (this.diskFull) return false;
          this.records.set(r.id, r);
          return true;
        },
        saveDraft: (r) => void (this.draft = r),
      },
      now: () => this.now,
      wallNow: () => 1_700_000_000_000 + this.now,
      newId: () => `session-${++id}`,
      onChange: (snapshot) => void (this.shown = snapshot),
      simulation: options.simulation ?? false,
    };
    this.controller = new SessionController(ports);
  }

  get snap() {
    return this.controller.snapshot();
  }

  /** What the windows know, and what is true now. The windows count active time themselves. */
  get views(): { shown: unknown; actual: unknown } {
    return { shown: { ...this.shown, activeMs: 0 }, actual: { ...this.snap, activeMs: 0 } };
  }

  send(command: Command): this {
    this.controller.handle(command);
    return this;
  }

  /**
   * Time passes with the camera seeing a pose, or nothing for null. Open eyes
   * blink every four seconds, unless something hides that.
   */
  run(ms: number, pose: Partial<Pose> | null = {}, { blinks = true } = {}): this {
    const end = this.now + ms;
    while (this.now < end) {
      this.now += 100;
      const { open, inference, token } = this.camera;
      if (open && inference && pose) {
        this.controller.cameraSample(token, poseToSample(this.now, { ...restingPose, ...(blinks && this.now % 4_000 === 0 ? closedPose : {}), ...pose }));
      }
      if (this.controller.needsTick && this.now % 200 === 0) this.controller.tick();
    }
    return this;
  }

  cameraUp(): this {
    this.controller.cameraStarted(this.camera.token, []);
    return this;
  }

  /** Start, calibrate, and put the window away. */
  begin(): this {
    this.send({ type: 'start' }).cameraUp().run(4_300);
    if (this.snap.phase !== 'studying') throw new Error(`Calibration ended in ${this.snap.phase}`);
    this.mainVisible = false;
    return this;
  }

  longClosure(): this {
    return this.run(2_200, closedPose).run(200);
  }

  play(completed = true): this {
    this.send({ type: 'prompt-play', id: this.snap.prompt!.id });
    this.run(10_000);
    return this.send({ type: 'game-finished', token: this.snap.game!.token, completed });
  }
}

export const minutes = (n: number): number => n * 60_000;
export { closedPose, config };
