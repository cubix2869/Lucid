import { expect, it } from 'vitest';
import { contactedHosts, launch } from './app';

it('releases the real camera on Pause and End, and resumes without calibrating again', async () => {
  const { app, window, until, errors, data } = await launch({ camera: 'video' });
  const captureOpen = () => app.windows().some((p) => p.url().includes('capture.html'));
  try {
    await window.click('text=Start session');
    await window.click('text=Allow camera');
    await until((s) => s.phase === 'studying', 40_000);
    await until((s) => s.camera.status === 'watching');
    expect(captureOpen()).toBe(true);

    await window.click('text=Pause');
    await expect.poll(captureOpen).toBe(false);
    await window.click('text=Resume');
    await until((s) => s.phase === 'studying' && s.camera.status === 'settling', 20_000);
    await until((s) => s.camera.status === 'watching');

    // Turning cues off releases the camera, and the timer goes on.
    await window.click('text=Turn off');
    await expect.poll(captureOpen).toBe(false);
    await window.waitForSelector('text=Camera off');
    await window.click('text=End');
    await until((s) => s.phase === 'reviewing');
    expect(captureOpen()).toBe(false);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
  // The whole run, model included, used no network.
  expect(contactedHosts(data)).toEqual([]);
});

it('tests the camera and the eyes, and closes with Settings or when the window is hidden', async () => {
  const { app, window, errors } = await launch({ camera: 'video' });
  const captureOpen = () => app.windows().some((p) => p.url().includes('capture.html'));
  try {
    await window.click('[aria-label=Settings]');
    await window.click('button:text-is("Test")');
    await window.waitForSelector('.camera-test-video[data-live=true]', { timeout: 20_000 });
    const hiddenAt = Date.now();
    await app.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows().find((w) => w.title === 'Lucid')!;
      if (process.platform === 'linux') main.hide();
      else main.minimize();
    });
    // macOS reports a minimized window only when its animation has ended.
    await expect.poll(captureOpen, { timeout: 5_000 }).toBe(false);
    console.log(`The camera test closed ${Date.now() - hiddenAt} ms after its window`);
    await app.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows().find((w) => w.title === 'Lucid')!;
      if (process.platform === 'linux') main.show();
      else main.restore();
    });
    await window.click('button:text-is("Test")');
    await expect.poll(captureOpen, { timeout: 5_000 }).toBe(true);
    // The person in the video shuts their eyes once in each pass.
    await window.waitForSelector('text=Now close your eyes', { timeout: 30_000 });
    await window.screenshot({ path: 'e2e/.cache/eye-check.png' });
    await window.waitForSelector('text=Lucid can tell when your eyes are shut.', { timeout: 80_000 });
    await window.click('dialog[open] [aria-label=Close]');
    await expect.poll(captureOpen).toBe(false);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

it('plays Orbit with a still target when motion is reduced', async () => {
  const { app, window, errors } = await launch({ camera: 'none' });
  try {
    await window.emulateMedia({ reducedMotion: 'reduce' });
    await window.click('[aria-label=Settings]');
    await window.click('text=Try Orbit');
    await window.waitForSelector('text=Tap when the arc fills.');
    expect(await window.locator('.orbit-pearl').count()).toBe(0);
    // Wait for a filled arc, then tap within its window. A slow machine may miss the first round's.
    const filled = () =>
      window.evaluate(() => {
        const canvas = document.querySelector<HTMLCanvasElement>('.orbit-target');
        if (!canvas) return 0;
        const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
        let sum = 0;
        for (let i = 3; i < data.length; i += 4) sum += data[i]!;
        return sum;
      });
    let outline = Infinity;
    const growth = async () => {
      const now = await filled();
      if (now > 0) outline = Math.min(outline, now);
      const visible = await window.evaluate(() => document.visibilityState);
      return visible === 'visible' ? now / outline : visible;
    };
    await growth();
    await window.screenshot({ path: 'e2e/.cache/still-outline.png' });
    await expect.poll(growth, { interval: 40, timeout: 10_000 }).toBeGreaterThan(1.5);
    await window.keyboard.press('Space');
    await window.waitForSelector('.orbit-dots [data-state=hit]');
    await window.screenshot({ path: 'e2e/.cache/still-hit.png' });
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});
