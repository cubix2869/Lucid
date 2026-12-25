import { expect, it } from 'vitest';
import { launch, panelPage, skipWaiting } from './app';

/**
 * The whole pipeline with real inference on footage of a real person: camera
 * track, face model, detector, policy and panel, while the main window is
 * minimized. In the 50 second video the eyes shut once (20 to 22.8 s). The rest
 * is ordinary blinks, six seconds of looking down (33.8 to 39.9 s), an empty
 * chair (39.9 to 43 s) and a smile.
 */
it('notices one long closure and nothing else, from the background', async () => {
  const { app, window, until, send, snapshot, errors, refusedLogging } = await launch({ camera: 'video' });
  try {
    await window.click('text=Start session');
    await window.click('text=Allow camera');
    await until((s) => s.calibration?.step === 'sampling', 30_000);
    await window.waitForSelector('.alignment-video[data-live=true]');
    await window.screenshot({ path: 'e2e/.cache/calibration.png' });
    await until((s) => s.phase === 'studying', 15_000);
    await skipWaiting(app);

    await app.evaluate(({ BrowserWindow }) => {
      const { controller } = globalThis.lucidTest;
      const samples: typeof globalThis.lucidTest.samples = [];
      globalThis.lucidTest.samples = samples;
      controller.onReading = (_, sample) => samples.push(sample);
      const main = BrowserWindow.getAllWindows().find((w) => w.title === 'Lucid')!;
      // A bare X server has no window manager to minimize with.
      if (process.platform === 'linux') main.hide();
      else main.minimize();
    });

    const prompted = await until((s) => s.prompt !== null, 30_000);
    expect(prompted.prompt).toMatchObject({ kind: 'long-closure', offer: 'reset', surface: 'panel' });
    const panel = await panelPage(app);
    await panel.waitForSelector('text=Quick reset?');
    await panel.screenshot({ path: 'e2e/.cache/panel.png' });
    const focus = await app.evaluate(({ BrowserWindow }) => ({
      focused: BrowserWindow.getFocusedWindow()?.title ?? null,
      panelVisible: globalThis.lucidTest.panel.visible,
    }));
    expect(focus).toEqual({ focused: null, panelVisible: true });
    await panel.click('text=Dismiss');
    await until((s) => s.prompt === null);

    // Through the glance down and the empty chair.
    await app.evaluate(({ app: electron }) => void electron.getAppMetrics());
    await new Promise((resolve) => setTimeout(resolve, 23_000));
    const result = await app.evaluate(({ app: electron }) => {
      const metrics = electron.getAppMetrics();
      const total = (pick: (m: Electron.ProcessMetric) => number): number =>
        Math.round(metrics.reduce((sum, m) => sum + pick(m), 0));
      const { controller, samples } = globalThis.lucidTest;
      const gaps = samples.slice(1).map((s, i) => s.t - samples[i]!.t);
      return {
        episodes: controller.episodeCount,
        rate: ((samples.length - 1) * 1000) / (samples.at(-1)!.t - samples[0]!.t),
        worstGap: Math.max(...gaps),
        dim: samples.some((s) => s.dim),
        missing: samples.filter((s) => s.quality === 'no-face').length,
        // Since the previous reading, which was just before the wait above.
        cpuPercentOfAllCores: total((m) => m.cpu.percentCPUUsage),
        memoryMb: metrics.map((m) => `${m.name ?? m.type} ${Math.round(m.memory.workingSetSize / 1024)}`),
      };
    });
    console.log('Measured in the background:', result);
    expect(result.episodes).toBe(1);
    expect(result.rate).toBeGreaterThan(8);
    expect(result.dim).toBe(false);
    expect(result.missing).toBeGreaterThan(5);

    await send({ type: 'end' });
    const ended = await snapshot();
    expect(ended.summary?.record).toMatchObject({ cameraUsed: true, resets: 0 });
    expect(ended.summary?.record.cueTimes).toHaveLength(1);
    await expect.poll(() => app.windows().some((p) => p.url().includes('capture.html'))).toBe(false);
    expect(await app.evaluate(() => globalThis.lucidTest.blockedRequests)).toEqual([]);
    expect(errors).toEqual([]);
    for (const message of refusedLogging) expect(message).toMatch(/violates|Refused/);
  } finally {
    await app.close();
  }
});

it('still notices it in a dim room, through the grain', async () => {
  const { app, window, until, errors } = await launch({ camera: 'dim' });
  try {
    await window.click('text=Start session');
    await window.click('text=Allow camera');
    await until((s) => s.phase === 'studying', 40_000);
    await skipWaiting(app);
    await app.evaluate(() => {
      const samples: typeof globalThis.lucidTest.samples = [];
      globalThis.lucidTest.samples = samples;
      globalThis.lucidTest.controller.onReading = (_, sample) => samples.push(sample);
    });
    // The video lasts 26 seconds, but a slow test machine can take 36 to play it.
    const prompted = await until((s) => s.prompt !== null, 75_000);
    expect(prompted.prompt).toMatchObject({ kind: 'long-closure' });
    // Blinks blur in this light, so none of it may count as eyes that never blink.
    expect(await app.evaluate(() => globalThis.lucidTest.samples.every((s) => s.dim))).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

it('keeps no pile of old frames in memory', async () => {
  const { app, window, until, errors } = await launch({ camera: 'video' });
  const usage = () =>
    app.evaluate(({ app: electron, BrowserWindow }) => {
      const page = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('capture.html'))!;
      const { memory, cpu } = electron.getAppMetrics().find((p) => p.pid === page.webContents.getOSProcessId())!;
      return { megabytes: Math.round(memory.workingSetSize / 1024), cpu: cpu.percentCPUUsage };
    });
  try {
    await window.click('text=Start session');
    await window.click('text=Allow camera');
    await until((s) => s.phase === 'studying', 40_000);
    await usage();
    // Drawing frames directly would by now have filled Chromium's cache of 512 MB.
    await window.waitForTimeout(35_000);
    const { megabytes, cpu } = await usage();
    console.log(`The camera page takes ${megabytes} MB and ${cpu.toFixed(1)}% of the processor`);
    expect(megabytes).toBeLessThan(450);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});
