import { mkdtempSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright';
import type { FaceSample } from '../src/core/types';
import type { SessionController } from '../src/main/controller';
import type { PanelWindow } from '../src/main/windows';
import type { Command, Snapshot } from '../src/shared/types';

const root = join(import.meta.dirname, '..');
const videos = { video: 'face-real.y4m', dim: 'face-dim.y4m' };
/** Makes Chromium use footage of a real person as the camera. */
export const videoArg = (name: keyof typeof videos): string =>
  `--use-file-for-fake-video-capture=${join(root, 'e2e/.cache', videos[name])}`;

/** What development builds expose to these tests. */
export interface TestHooks {
  controller: SessionController;
  panel: PanelWindow;
  blockedRequests: string[];
  samples: FaceSample[];
}
declare global {
  var lucidTest: TestHooks;
}

export interface LucidApp {
  app: ElectronApplication;
  window: Page;
  data: string;
  /** Errors logged by any page, except for refused usage logging. */
  errors: string[];
  /** MediaPipe's attempts to report usage, each refused by the page's policy. */
  refusedLogging: string[];
  snapshot(): Promise<Snapshot>;
  send(command: Command): Promise<void>;
  until(check: (s: Snapshot) => boolean, timeoutMs?: number): Promise<Snapshot>;
}

interface LaunchOptions {
  data?: string;
  /** 'video' and 'dim' play footage of a real person. 'none' has no camera at all. */
  camera: 'video' | 'dim' | 'none' | 'simulated';
  speed?: number;
}

export async function launch({ data, camera, speed = 1 }: LaunchOptions): Promise<LucidApp> {
  const folder = data ?? mkdtempSync(join(tmpdir(), 'lucid-e2e-'));
  const args = [`--user-data-dir=${folder}`, `--log-net-log=${join(folder, 'net.json')}`, root];
  if (process.platform === 'linux') args.unshift('--no-sandbox');
  if (camera !== 'simulated') {
    const devices = camera === 'none' ? '=device-count=0' : '';
    args.unshift(`--use-fake-device-for-media-stream${devices}`);
  }
  if (camera === 'video' || camera === 'dim') args.unshift(videoArg(camera));
  const app = await _electron.launch({
    executablePath: createRequire(import.meta.url)('electron') as unknown as string,
    args,
    env: {
      ...(process.env as Record<string, string>),
      ...(camera === 'simulated' ? { LUCID_SIMULATE: '1', LUCID_SPEED: String(speed) } : {}),
    },
  });
  const errors: string[] = [];
  const refusedLogging: string[] = [];
  const listen = (page: Page): void => {
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      // MediaPipe reports its start-up on the error stream.
      if (message.type() !== 'error' || /^(INFO|W\d|I\d)/.test(message.text())) return;
      const logging = message.text().includes('odml.pa.googleapis.com');
      (logging ? refusedLogging : errors).push(message.text());
    });
  };
  app.on('window', listen);
  const window = await app.firstWindow();
  listen(window);
  await window.waitForSelector('.wordmark');

  const snapshot = (): Promise<Snapshot> => app.evaluate(() => globalThis.lucidTest.controller.snapshot());
  return {
    app,
    window,
    data: folder,
    errors,
    refusedLogging,
    snapshot,
    send: (command) => app.evaluate((_, c) => globalThis.lucidTest.controller.handle(c), command),
    async until(check, timeoutMs = 15_000) {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const s = await snapshot();
        if (check(s)) return s;
        if (Date.now() > deadline) throw new Error(`Timed out in ${JSON.stringify(s)}\n${errors.join('\n')}`);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    },
  };
}

/** Host names that the app, or Chromium inside it, tried to reach. Call it after closing. */
export function contactedHosts(data: string): string[] {
  const log = readFileSync(join(data, 'net.json'), 'utf8');
  const hosts = [...log.matchAll(/"(?:url|host)":"(?:https?:\/\/)?([a-z0-9.-]+\.[a-z]{2,})[:/"]/g)].map((m) => m[1]!);
  return [...new Set(hosts)];
}

/** Skips the opening minute and any cooldown, to keep the tests short. */
export const skipWaiting = (app: ElectronApplication): Promise<void> =>
  app.evaluate(() => {
    const { session } = globalThis.lucidTest.controller as unknown as {
      session: { clock: { accumulated: number }; policy: { cooldownFrom: number | null } };
    };
    session.clock.accumulated += 60_000;
    session.policy.cooldownFrom = null;
  });

export async function panelPage(app: ElectronApplication): Promise<Page> {
  for (let i = 0; i < 100; i++) {
    const page = app.windows().find((p) => p.url().includes('panel.html'));
    if (page) return page;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('The panel never loaded');
}
