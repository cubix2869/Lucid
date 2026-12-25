import { expect, it } from 'vitest';
import { launch, panelPage, skipWaiting } from './app';


it('runs a session from Start to Score, with Orbit in the panel', async () => {
  const { app, window, until, send, errors } = await launch({ camera: 'simulated', speed: 1 });
  const play = (name: 'long closure') =>
    app.evaluate((_, n) => {
      const { controller } = globalThis.lucidTest;
      const { ports } = controller as unknown as { ports: { camera: { play(name: string): void } } };
      ports.camera.play(n);
    }, name);
  try {
    // The goal is edited in place. Escape cancels and Enter saves.
    await window.click('text=Add a goal');
    await window.keyboard.type('Wrong');
    await window.keyboard.press('Escape');
    await window.waitForSelector('text=Add a goal');
    await window.click('text=Add a goal');
    await window.keyboard.type('Finish three least-squares problems');
    await window.keyboard.press('Enter');
    await window.waitForSelector('.goal-button >> text=Finish three');

    // A long goal is cut short inside the ring, and moves nothing.
    const place = () =>
      window.$eval('.goal-button', (goal) => {
        const ring = goal.closest('.halo')!.getBoundingClientRect();
        const { left, right } = goal.getBoundingClientRect();
        return { inside: left > ring.left && right < ring.right, centre: Math.abs(Math.round((left + right) / 2 - (ring.left + ring.right) / 2)) };
      });
    await send({ type: 'set-goal', goal: 'Finish three least-squares problems, '.repeat(3) });
    await window.waitForSelector('.goal-button >> text=problems, Finish');
    expect(await place()).toEqual({ inside: true, centre: 0 });
    await send({ type: 'set-goal', goal: 'Finish three least-squares problems' });

    await window.click('text=Start session');
    await window.click('text=Allow camera');
    await until((s) => s.phase === 'studying');
    await skipWaiting(app);
    const panel = await panelPage(app);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.title === 'Lucid')!.hide());
    await window.waitForTimeout(2_500);
    await play('long closure');
    await until((s) => s.prompt?.surface === 'panel');

    await panel.click('text=Play');
    await until((s) => s.phase === 'playing');
    const before = (await until(() => true)).activeMs;
    await panel.waitForSelector('.orbit-target');
    // One early press in the first round, then hands off.
    await panel.waitForTimeout(1_100);
    await panel.keyboard.press('Space');
    await panel.waitForSelector('[data-state=miss], [data-state=hit]');
    const after = await until((s) => s.phase === 'studying', 20_000);
    expect(after.activeMs - before).toBeLessThan(500);
    expect(after.game).toBeNull();
    await expect.poll(() => app.evaluate(() => globalThis.lucidTest.panel.visible)).toBe(false);

    // Ending from the menu bar while a game is open wins, and shows the window.
    await app.evaluate(() => globalThis.lucidTest.controller.handle({ type: 'end' }));
    await until((s) => s.phase === 'reviewing');
    await window.waitForSelector('text=How much did you get done?');
    await window.click('.rating-choice:has-text("75")');
    await window.waitForSelector('text=Session complete');
    expect(await window.textContent('.score-number')).toBe('75');
    expect(await window.textContent('.facts')).toContain('1 reset');
    await window.click('text=Edit');
    await window.click('.rating-choice:has-text("100")');
    expect(await window.textContent('.score-number')).toBe('100');
    await window.click('text=How it’s calculated');
    await window.waitForSelector('text=Camera coverage');
    // The keyboard stays on the button that was pressed.
    expect(await window.evaluate(() => document.activeElement?.textContent)).toBe('How it’s calculated');
    await window.click('text=Done');
    await window.waitForSelector('text=Start session');
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

it('plays a practice game with the keyboard and leaves no trace', async () => {
  const { app, window, snapshot, errors } = await launch({ camera: 'none' });
  try {
    await window.click('[aria-label=Settings]');
    await window.click('text=Try Orbit');
    await window.waitForSelector('.orbit-target');
    await window.waitForTimeout(1_200);
    await window.keyboard.press('Space');
    await window.waitForSelector('.orbit-dots [data-state=miss], .orbit-dots [data-state=hit]');
    await window.keyboard.press('Escape');
    await window.waitForSelector('text=Start session');
    expect(await snapshot()).toMatchObject({ phase: 'idle', summary: null });
    expect(await window.evaluate(() => globalThis.window.lucid.history({ type: 'list' }))).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

it('shows a prompt above an open sheet, and closes the sheet for the game', async () => {
  const { app, window, until, send, errors } = await launch({ camera: 'simulated' });
  try {
    await window.click('text=Start session');
    await window.click('text=Allow camera');
    await until((s) => s.phase === 'studying');
    await send({ type: 'set-writing', on: true });
    await window.waitForSelector('.status-line >> text=Writing on paper');
    await send({ type: 'set-cues', on: false });
    await window.waitForSelector('.status-line >> text=Camera off');
    await send({ type: 'set-writing', on: false });
    await send({ type: 'set-cues', on: true });
    await until((s) => s.phase === 'studying');
    await skipWaiting(app);
    await window.click('[aria-label=Settings]');
    await window.waitForTimeout(2_500);
    await app.evaluate(() => {
      const { controller } = globalThis.lucidTest;
      const { ports } = controller as unknown as { ports: { camera: { play(name: string): void } } };
      ports.camera.play('long closure');
    });
    await until((s) => s.prompt?.surface === 'main');
    // It moves to the window when the sheet closes, and back.
    await window.waitForSelector('dialog .prompt');
    await window.click('dialog[open] [aria-label=Close]', { timeout: 2_000 });
    await window.waitForSelector('.app > .prompt-corner .prompt');
    await window.click('[aria-label=History]');
    await window.click('dialog .prompt >> text=Play', { timeout: 2_000 });
    await window.waitForSelector('.orbit-target');
    expect(await window.$('dialog[open]')).toBeNull();
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

it('offers the same choices in the menus, and opens Settings without a window', async () => {
  const { app, window, until, send, errors } = await launch({ camera: 'simulated' });
  const cues = () =>
    app.evaluate(({ Menu }) => {
      const items = Menu.getApplicationMenu()!.items.flatMap((m) => m.submenu?.items ?? []);
      const { checked, enabled } = items.find((m) => m.label === 'Camera Cues')!;
      return { checked, enabled };
    });
  try {
    expect(await cues()).toEqual({ checked: true, enabled: true });
    await window.click('text=Start session');
    // The camera is still closed at the privacy question, but cues are wanted.
    await window.waitForSelector('text=Allow camera');
    expect(await cues()).toEqual({ checked: true, enabled: true });
    await window.click('text=Allow camera');
    await until((s) => s.phase === 'studying');
    await send({ type: 'pause' });
    expect(await cues()).toEqual({ checked: true, enabled: false });
    await send({ type: 'resume' });
    await send({ type: 'set-cues', on: false });
    expect(await cues()).toEqual({ checked: false, enabled: true });

    const opened = app.waitForEvent('window');
    await app.evaluate(({ BrowserWindow, Menu }) => {
      BrowserWindow.getAllWindows().find((w) => w.title === 'Lucid')!.destroy();
      const items = Menu.getApplicationMenu()!.items.flatMap((m) => m.submenu?.items ?? []);
      items.find((m) => m.label === 'Settings…')!.click();
    });
    await (await opened).waitForSelector('dialog[open] >> text=Sensitivity');
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

it('does not return to a practice game that a session interrupted', async () => {
  const { app, window, until, send, errors } = await launch({ camera: 'none' });
  try {
    await send({ type: 'set-cues', on: false });
    await window.click('[aria-label=Settings]');
    await window.click('text=Try Orbit');
    await window.waitForSelector('.orbit-target');
    await send({ type: 'start' }); // From the menu bar.
    await window.waitForSelector('text=Pause');
    await send({ type: 'pause' });
    await until((s) => s.phase === 'paused');
    await window.click('text=Resume', { timeout: 2_000 });
    expect((await until((s) => s.phase === 'studying')).phase).toBe('studying');
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

it('offers every way out of a camera problem, even in the smallest window', async () => {
  const { app, window, until, send, errors } = await launch({ camera: 'simulated' });
  try {
    await app.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows().find((w) => w.title === 'Lucid')!;
      const [width, height] = main.getMinimumSize();
      main.setSize(width!, height!);
    });
    await window.click('text=Start session');
    await window.click('text=Allow camera');
    for (const error of ['denied', 'busy', 'not-found', 'model', 'disconnected', 'timeout', 'no-face'] as const) {
      await until((s) => s.phase === 'calibrating');
      await app.evaluate((_, e) => {
        const { controller } = globalThis.lucidTest;
        controller.cameraFailed((controller as unknown as { cameraToken: number }).cameraToken, e);
      }, error);
      await window.waitForSelector('text=Continue without camera');
      const buttons = await window.$$eval('.controls button', (all) =>
        all.map((b) => ({ text: b.textContent, inside: b.getBoundingClientRect().bottom <= innerHeight })),
      );
      expect(buttons.map((b) => b.text)).toEqual(expect.arrayContaining(['Continue without camera', 'Retry']));
      expect(buttons.some((b) => b.text === 'Open System Settings')).toBe(error === 'denied');
      expect(buttons.filter((b) => !b.inside)).toEqual([]);
      await send({ type: 'retry-camera' });
    }
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});
