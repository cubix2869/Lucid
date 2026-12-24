import type { FaceSample } from '../core/types';
import { ScenarioPlayer, type ScenarioName } from '../core/simulation';
import { config } from '../shared/config';
import type { CameraPort } from './controller';

/**
 * Development only. Replays synthetic face signals through the real detector
 * and prompt policy. It is never used as a substitute for a broken camera: it
 * runs only when Lucid is launched with LUCID_SIMULATE=1.
 */
export class SimulatedCamera implements CameraPort {
  private timer: NodeJS.Timeout | null = null;
  private inference = true;
  private readonly player = new ScenarioPlayer();

  constructor(
    private readonly now: () => number,
    private readonly speed: number,
    private readonly events: {
      started(token: number): void;
      sample(token: number, sample: FaceSample, inferenceMs: number): void;
    },
  ) {}

  play(name: ScenarioName): void {
    this.player.play(name);
  }

  start(token: number): void {
    this.stop();
    this.inference = true;
    let next = this.now();
    let started = false;
    const step = 1000 / config.capture.inferenceFps;
    this.timer = setInterval(() => {
      if (!started) {
        started = true;
        next = this.now();
        this.events.started(token);
      }
      // At high speeds several simulated frames pass per real tick.
      for (; next <= this.now() && this.timer; next += step) {
        const sample = this.player.sampleAt(next);
        if (sample && this.inference) this.events.sample(token, sample, 0);
      }
    }, Math.max(5, step / this.speed));
  }

  setPreview(): void {}

  setInference(on: boolean): void {
    this.inference = on;
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
