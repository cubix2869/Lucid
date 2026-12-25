import { expect, it } from 'vitest';
import { launch } from './app';

it('works without a camera, and history survives a restart until deleted', async () => {
  const first = await launch({ camera: 'none' });
  await first.window.click('text=Start session');
  await first.window.click('text=Allow camera');
  await first.window.waitForSelector('text=No camera is connected.', { timeout: 30_000 });
  await first.window.click('text=Continue without camera');
  await first.until((s) => s.phase === 'studying' && s.activeMs > 10_200, 15_000);
  // Quit in the middle: the session is kept, without an answer.
  await first.app.close();

  const second = await launch({ camera: 'none', data: first.data });
  await second.window.click('[aria-label=History]');
  await second.window.click('.history-row');
  await second.window.waitForSelector('text=No score');
  await second.window.click('text=Add progress');
  await second.window.click('.rating-choice:has-text("50")');
  await second.window.waitForSelector('text=Productivity only');
  await second.app.close();

  const third = await launch({ camera: 'none', data: first.data });
  await third.window.click('[aria-label=History]');
  expect(await third.window.textContent('.history-score')).toContain('50');
  await third.window.click('.history-row');
  await third.window.click('[aria-label="Delete session"]');
  await third.window.click('text=Delete >> nth=-1');
  await third.window.waitForSelector('text=No sessions yet');
  await third.app.close();

  const fourth = await launch({ camera: 'none', data: first.data });
  await fourth.window.click('[aria-label=History]');
  await fourth.window.waitForSelector('text=No sessions yet');
  await fourth.app.close();
}, 90_000);

it('explains once that closing the window keeps the session', async () => {
  const { app, window, until } = await launch({ camera: 'none' });
  const close = () =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.title === 'Lucid')!.close());
  const visible = () =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.title === 'Lucid')!.isVisible());
  try {
    await window.click('[aria-label="Camera cues"]');
    await window.click('text=Start session');
    await until((s) => s.phase === 'studying');
    await close();
    await window.click('text=Got it');
    await expect.poll(visible).toBe(false);
    expect((await until(() => true)).phase).toBe('studying');
    await app.evaluate(({ app: electron }) => void electron.emit('activate'));
    await expect.poll(visible).toBe(true);
    await close();
    await expect.poll(visible).toBe(false);
  } finally {
    await app.close();
  }
});

it('keeps a session when the app is killed', async () => {
  const first = await launch({ camera: 'none' });
  await first.window.click('[aria-label="Camera cues"]');
  await first.window.click('text=Start session');
  await first.until((s) => s.activeMs > 10_200, 15_000);
  // Pausing writes the session so far, as happens every minute anyway.
  await first.send({ type: 'pause' });
  await first.send({ type: 'resume' });
  const gone = new Promise((resolve) => first.app.process().once('exit', resolve));
  first.app.process().kill('SIGKILL');
  await gone;

  const second = await launch({ camera: 'none', data: first.data });
  await second.window.click('[aria-label=History]');
  await second.window.waitForSelector('.history-row');
  expect(await second.window.locator('.history-row').count()).toBe(1);
  await second.app.close();
}, 60_000);
