import { expect, it } from 'vitest';
import { launch, panelPage, skipWaiting, type LucidApp } from './app';

/** Crashes the page of the window with this title, as a fault in Chromium would. */
const crash = ({ app }: LucidApp, title: string): Promise<void> =>
  app.evaluate(async ({ BrowserWindow }, name) => {
    const { webContents } = BrowserWindow.getAllWindows().find((w) => w.title === name)!;
    const gone = new Promise((resolve) => webContents.once('render-process-gone', resolve));
    webContents.forcefullyCrashRenderer();
    await gone;
  }, title);

/** Text on a window's page. Playwright gives up on a page that has crashed once. */
const textOf = ({ app }: LucidApp, title: string): Promise<string> =>
  app.evaluate(async ({ BrowserWindow }, name) => {
    const window = BrowserWindow.getAllWindows().find((w) => w.title === name);
    if (!window || window.webContents.isCrashed() || window.webContents.isLoading()) return '';
    return (await window.webContents.executeJavaScript('document.body.innerText')) as string;
  }, title);

/** Makes a cue due, once the detector has seen open eyes for a while. */
const closeEyes = async ({ app }: LucidApp): Promise<void> => {
  await skipWaiting(app);
  await new Promise((resolve) => setTimeout(resolve, 2_500));
  await app.evaluate(() => {
    const { ports } = globalThis.lucidTest.controller as unknown as { ports: { camera: { play(name: string): void } } };
    ports.camera.play('long closure');
  });
};

it('brings the main window back after its page crashes, with the session as it was', async () => {
  const lucid = await launch({ camera: 'simulated' });
  const { app, window, until, snapshot } = lucid;
  try {
    await window.click('text=Start session');
    await window.click('text=Allow camera');
    await until((s) => s.phase === 'studying');
    await crash(lucid, 'Lucid');
    await expect.poll(() => textOf(lucid, 'Lucid'), { timeout: 10_000 }).toContain('Pause');
    expect((await snapshot()).phase).toBe('studying');

    // A second crash straight away is not answered with an endless loop.
    await crash(lucid, 'Lucid');
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(await textOf(lucid, 'Lucid')).toBe('');
    // Cues go to the corner instead of the dead window.
    await closeEyes(lucid);
    expect((await until((s) => s.prompt !== null)).prompt?.surface).toBe('panel');
    // Opening Lucid again repairs it.
    await app.evaluate(({ app: electron }) => void electron.emit('activate'));
    await expect.poll(() => textOf(lucid, 'Lucid'), { timeout: 10_000 }).toContain('Pause');
  } finally {
    await app.close();
  }
});

it('goes back to studying when the corner card crashes during a game, and makes a new card', async () => {
  const lucid = await launch({ camera: 'simulated' });
  const { app, window, until, send } = lucid;
  try {
    await window.click('text=Start session');
    await window.click('text=Allow camera');
    await until((s) => s.phase === 'studying');
    await panelPage(app);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.title === 'Lucid')!.hide());
    await closeEyes(lucid);
    const { prompt } = await until((s) => s.prompt?.surface === 'panel');
    await send({ type: 'prompt-play', id: prompt!.id });
    await until((s) => s.phase === 'playing');
    await crash(lucid, 'Lucid prompt');
    await until((s) => s.phase === 'studying' && s.game === null);
    const cards = () =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
          .filter((w) => w.title === 'Lucid prompt')
          .map((w) => ({ crashed: w.webContents.isCrashed(), visible: w.isVisible() })),
      );
    await expect.poll(cards).toEqual([{ crashed: false, visible: false }]);
  } finally {
    await app.close();
  }
});

it('offers a way back when the window cannot be drawn', async () => {
  const { app, window, until, snapshot } = await launch({ camera: 'none' });
  try {
    await window.click('[aria-label="Camera cues"]');
    await window.click('text=Start session');
    await until((s) => s.phase === 'studying');
    // A state that no page expects.
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows().find((w) => w.title === 'Lucid')!.webContents.send('lucid:state', { phase: 'studying' });
    });
    await window.waitForSelector('text=Lucid couldn’t draw this window.');
    await window.waitForTimeout(400);
    await window.screenshot({ path: 'e2e/.cache/rescue.png' });
    await window.click('text=Try again');
    await window.waitForSelector('text=Pause');
    expect((await snapshot()).phase).toBe('studying');
  } finally {
    await app.close();
  }
});
