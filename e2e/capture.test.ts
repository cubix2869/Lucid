import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import type { FaceSample } from '../src/core/types';
import { launch, type LucidApp } from './app';

/** What the camera page's camera shows. The person comes from the footage. */
type Scene = 'person' | 'still' | 'dark' | 'glare' | 'dusk' | 'backlit' | 'unplugged';

/** Chromium's own, and missing from TypeScript's library. */
declare const MediaStreamTrackGenerator: new (init: { kind: 'video' }) => MediaStreamTrack & {
  writable: WritableStream<VideoFrame>;
};

/** Runs on the camera page before its own code, and puts the scenes in place of the camera. */
function installScenes(): void {
  if (!location.href.includes('capture.html')) return;
  const page = globalThis as unknown as { scene: Scene; filter: string };
  page.scene = 'person';
  const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    const [camera] = (await open(constraints)).getVideoTracks();
    const processor = new MediaStreamTrackProcessor({ track: camera! });
    const track = new MediaStreamTrackGenerator({ kind: 'video' });
    const writer = track.writable.getWriter();
    const canvas = new OffscreenCanvas(640, 480);
    const context = canvas.getContext('2d')!;
    const paint = (frame: VideoFrame): void => {
      const { scene } = page;
      if (scene === 'still') return;
      const light = scene === 'dark' ? 0.04 : scene === 'dusk' || scene === 'backlit' ? 0.45 : 1;
      context.filter = `brightness(${light})`;
      context.drawImage(frame, 0, 0, 640, 480);
      context.filter = 'none';
      context.fillStyle = 'white';
      if (scene === 'glare') context.fillRect(0, 0, 640, 480);
      if (scene === 'backlit') context.fillRect(0, 0, 160, 480);
      if (scene === 'backlit') context.fillRect(480, 0, 160, 480);
      // A live sensor never gives the same picture twice.
      context.fillStyle = `rgb(${Math.random() * 40} 0 0)`;
      context.fillRect(320, 240, 2, 2);
    };
    void processor.readable.pipeTo(
      new WritableStream<VideoFrame>({
        async write(frame) {
          paint(frame);
          const { timestamp } = frame;
          frame.close();
          if (page.scene === 'unplugged') track.stop();
          else await writer.write(new VideoFrame(canvas, { timestamp }));
        },
      }),
    );
    return new MediaStream([track]);
  };
}

const capturePage = ({ app }: LucidApp) => app.windows().find((p) => p.url().includes('capture.html'))!;

const show = (lucid: LucidApp, scene: Scene): Promise<void> =>
  capturePage(lucid).evaluate((next) => {
    (globalThis as unknown as { scene: Scene }).scene = next;
  }, scene);

it('knows a frozen picture, bad light and an unplugged camera, and rests on request', async () => {
  const lucid = await launch({ camera: 'video' });
  const { app, window, until, errors } = lucid;
  try {
    await app.context().addInitScript(installScenes);
    await window.click('text=Start session');
    await window.click('text=Allow camera');
    await until((s) => s.phase === 'studying', 40_000);
    await app.evaluate(() => {
      const samples: FaceSample[] = [];
      globalThis.lucidTest.samples = samples;
      const { controller } = globalThis.lucidTest;
      const receive = controller.cameraSample.bind(controller);
      controller.cameraSample = (token, sample) => {
        samples.push(sample);
        receive(token, sample);
      };
    });
    const quality = () => app.evaluate(() => globalThis.lucidTest.samples.at(-1)?.quality);

    await expect.poll(quality).toBe('ok');
    for (const [scene, result] of [
      ['still', 'frozen'],
      ['dark', 'poor-light'],
      ['glare', 'poor-light'],
    ] as const) {
      await show(lucid, scene);
      await expect.poll(quality, { timeout: 10_000 }).toBe(result);
      await until((s) => s.camera.status === 'unclear');
      await show(lucid, 'person');
      await expect.poll(quality, { timeout: 10_000 }).toBe('ok');
    }

    // During Orbit the camera stays open, but nothing is measured.
    const rest = (on: boolean) =>
      app.evaluate((_, value) => {
        const { ports } = globalThis.lucidTest.controller as unknown as {
          ports: { camera: { setInference(on: boolean): void } };
        };
        ports.camera.setInference(value);
      }, on);
    const count = () => app.evaluate(() => globalThis.lucidTest.samples.length);
    await rest(false);
    await window.waitForTimeout(500);
    const before = await count();
    await window.waitForTimeout(1_000);
    expect(await count()).toBe(before);
    await rest(true);
    await expect.poll(count).toBeGreaterThan(before);

    // An unplugged camera costs the cues, not the session.
    await show(lucid, 'unplugged');
    const { phase, camera, clockRunning } = await until((s) => s.camera.status === 'failed');
    expect({ phase, error: camera.error, clockRunning }).toEqual({
      phase: 'studying',
      error: 'disconnected',
      clockRunning: true,
    });
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

it('brightens a dim picture for the model, and a dim face in front of a bright window', async () => {
  const lucid = await launch({ camera: 'video' });
  const { app, window, until } = lucid;
  try {
    await app.context().addInitScript(installScenes);
    await app.context().addInitScript(() => {
      // Notes how the last frame for the model was drawn.
      const { prototype } = OffscreenCanvasRenderingContext2D;
      const filter = Object.getOwnPropertyDescriptor(prototype, 'filter')!;
      Object.defineProperty(prototype, 'filter', {
        ...filter,
        set(this: OffscreenCanvasRenderingContext2D, value: string) {
          filter.set!.call(this, value);
          if (value === 'none' || Number(/[\d.]+/.exec(value)) > 1) (globalThis as { drawn?: string }).drawn = value;
        },
      });
    });
    await window.click('text=Start session');
    await window.click('text=Allow camera');
    await until((s) => s.phase === 'studying', 40_000);
    const drawn = () => capturePage(lucid).evaluate(() => (globalThis as { drawn?: string }).drawn);
    for (const scene of ['dusk', 'person', 'backlit'] as const) {
      await show(lucid, scene);
      const expected = scene === 'person' ? /^none$/ : /^brightness\([12]/;
      await expect.poll(drawn, { interval: 10, timeout: 15_000 }).toMatch(expected);
    }
  } finally {
    await app.close();
  }
});

it('falls back when the chosen camera is gone and its frames cannot be copied', async () => {
  const data = mkdtempSync(join(tmpdir(), 'lucid-e2e-'));
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ schema: 1, deviceId: 'gone', cameraExplained: true }));
  const { app, window, until, errors } = await launch({ camera: 'video', data });
  try {
    await app.context().addInitScript(() => {
      VideoFrame.prototype.copyTo = () => Promise.reject(new DOMException('No', 'NotSupportedError'));
    });
    await window.click('text=Start session');
    await until((s) => s.phase === 'studying', 40_000);
    await until((s) => s.camera.status === 'watching');
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

it.each([
  ['NotAllowedError', 'denied'],
  ['NotReadableError', 'busy'],
  ['NotFoundError', 'not-found'],
])('explains %s from the camera as %s', async (name, reason) => {
  const { app, window, until } = await launch({ camera: 'video' });
  try {
    await app.context().addInitScript((failure) => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('No', failure));
    }, name);
    await window.click('text=Start session');
    await window.click('text=Allow camera');
    const { camera, calibration } = await until((s) => s.camera.error !== null, 25_000);
    expect([camera.error, calibration?.step]).toEqual([reason, 'failed']);
  } finally {
    await app.close();
  }
});
