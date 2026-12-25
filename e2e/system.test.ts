import { expect, it } from 'vitest';
import { launch, type LucidApp } from './app';

const captureOpen = ({ app }: LucidApp) => app.windows().some((p) => p.url().includes('capture.html'));
const capturePage = ({ app }: LucidApp) => app.windows().find((p) => p.url().includes('capture.html'))!;

async function study(lucid: LucidApp): Promise<void> {
  await lucid.window.click('text=Start session');
  await lucid.window.click('text=Allow camera');
  await lucid.until((s) => s.phase === 'studying', 40_000);
}

it('pauses and closes the camera when the Mac locks, sleeps or changes user, and waits for you', async () => {
  const lucid = await launch({ camera: 'video' });
  const { app, window, until, snapshot, errors } = lucid;
  try {
    await study(lucid);
    for (const event of ['lock-screen', 'suspend', 'user-did-resign-active']) {
      await app.evaluate(({ powerMonitor }, name) => void powerMonitor.emit(name), event);
      expect(await snapshot()).toMatchObject({ phase: 'paused', pauseReason: 'system', clockRunning: false });
      await window.waitForSelector('text=Paused while your Mac was locked or asleep.');
      await expect.poll(() => captureOpen(lucid)).toBe(false);
      // Unlocking alone does not open the camera again.
      await app.evaluate(({ powerMonitor }) => {
        for (const name of ['unlock-screen', 'resume', 'user-did-become-active']) powerMonitor.emit(name);
      });
      await window.waitForTimeout(300);
      expect((await snapshot()).phase).toBe('paused');
      expect(captureOpen(lucid)).toBe(false);
      await window.click('text=Resume');
      await until((s) => s.phase === 'studying' && s.camera.status !== 'starting', 20_000);
    }
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

it('keeps the display on while somebody studies, and only then', async () => {
  const lucid = await launch({ camera: 'none' });
  const { app, window } = lucid;
  try {
    await app.evaluate(({ powerSaveBlocker, powerMonitor }) => {
      const state = globalThis as unknown as { awake: string[]; idle: number };
      state.awake = [];
      state.idle = 0;
      powerSaveBlocker.start = (type) => state.awake.push(type);
      powerSaveBlocker.stop = () => state.awake.pop() !== undefined;
      powerMonitor.getSystemIdleTime = () => state.idle;
    });
    const awake = () => app.evaluate(() => (globalThis as unknown as { awake: string[] }).awake);
    await window.click('[aria-label="Camera cues"]');
    expect(await awake()).toEqual([]);
    await window.click('text=Start session');
    await expect.poll(awake).toEqual(['prevent-display-sleep']);
    await window.click('text=Pause');
    await expect.poll(awake).toEqual([]);
    await window.click('text=Resume');
    await expect.poll(awake).toEqual(['prevent-display-sleep']);
    // Paper keeps nobody at the keyboard, so an hour without it is not enough by itself.
    await app.evaluate(() => void ((globalThis as unknown as { idle: number }).idle = 3_600));
    await window.waitForTimeout(1_500);
    expect(await awake()).toEqual(['prevent-display-sleep']);
    // An hour without a face or a key is.
    await app.evaluate(() => {
      const { controller } = globalThis.lucidTest as unknown as { controller: { faceSeenAt: number } };
      controller.faceSeenAt -= 3_600_000;
    });
    await expect.poll(awake).toEqual([]);
  } finally {
    await app.close();
  }
});

it('survives a camera page that crashes, hangs or never opens the camera', async () => {
  const lucid = await launch({ camera: 'video' });
  const { app, window, until, snapshot } = lucid;
  try {
    await study(lucid);
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL().includes('capture.html'))!
        .webContents.forcefullyCrashRenderer(),
    );
    const crashed = await until((s) => s.camera.status === 'failed');
    expect([crashed.phase, crashed.camera.error]).toEqual(['studying', 'model']);
    await window.click('text=Try again');
    // Trying again measures the open eyes afresh.
    await until((s) => s.phase === 'calibrating');
    await until((s) => s.phase === 'studying' && s.camera.status === 'watching', 40_000);

    // A page that no longer answers cannot hold on to the camera.
    await capturePage(lucid).evaluate(() => {
      setTimeout(() => {
        for (;;);
      });
    });
    await until((s) => s.camera.status === 'unclear');
    await window.click('text=Pause');
    await expect
      .poll(
        () =>
          app.evaluate(({ BrowserWindow }) =>
            BrowserWindow.getAllWindows().some((w) => w.webContents.getURL().includes('capture.html')),
          ),
        { timeout: 2_000 },
      )
      .toBe(false);

    await app.context().addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => new Promise(() => {});
    });
    await window.click('text=Resume');
    const { phase, camera } = await until((s) => s.camera.status === 'failed', 30_000);
    expect([phase, camera.error]).toEqual(['studying', 'timeout']);
    expect((await snapshot()).clockRunning).toBe(true);
  } finally {
    await app.close();
  }
});
