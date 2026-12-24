import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { _electron } from 'playwright';
import { expect, it } from 'vitest';
import { launch, panelPage, skipWaiting } from './app';

const run = (command: string, ...args: string[]): string => execFileSync(command, args, { encoding: 'utf8' });
/** Process id of the app that has the menu bar. */
const frontmost = (): number =>
  Number(/"pid"\s*=\s*(\d+)/.exec(run('lsappinfo', 'info', '-only', 'pid', run('lsappinfo', 'front').trim()))?.[1]);
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The panel must not take over from the app in front: not when it appears, not
 * while Orbit has the keyboard, and not afterwards. Full screen covers Spaces.
 */
it.runIf(process.platform === 'darwin').each([
  ['a window', []],
  ['a full-screen app', ['--full']],
])('the panel leaves %s in front', async (name, flags) => {
  const lucid = await launch({ camera: 'simulated' });
  const reader = await _electron.launch({
    executablePath: createRequire(import.meta.url)('electron') as unknown as string,
    args: [join(import.meta.dirname, 'fixtures.fullscreen.cjs'), ...flags],
  });
  const label = flags.length ? 'fullscreen' : 'window';
  const shoot = (step: string): string => run('screencapture', '-x', `e2e/.cache/mac-${label}-${step}.png`);
  try {
    await lucid.window.click('text=Start session');
    await lucid.window.click('text=Allow camera');
    await lucid.until((s) => s.phase === 'studying');
    shoot('session');
    await skipWaiting(lucid.app);
    await lucid.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().find((w) => w.title === 'Lucid')!.minimize(),
    );
    const readerPage = await reader.firstWindow();
    const readerPid = reader.process().pid!;
    await reader.evaluate(({ app, BrowserWindow }) => {
      app.focus({ steal: true });
      BrowserWindow.getAllWindows()[0]!.focus();
    });
    await wait(3_000);
    expect(frontmost(), name).toBe(readerPid);

    await lucid.app.evaluate(() => {
      const { ports } = globalThis.lucidTest.controller as unknown as {
        ports: { camera: { play(name: string): void } };
      };
      ports.camera.play('long closure');
    });
    await lucid.until((s) => s.prompt?.surface === 'panel');
    await wait(600);
    shoot('prompt');
    const place = await lucid.app.evaluate(({ BrowserWindow, screen }) => ({
      panel: BrowserWindow.getAllWindows().find((w) => w.title === 'Lucid prompt')!.getBounds(),
      area: screen.getPrimaryDisplay().workArea,
    }));
    console.log(`Over ${name}:`, place);
    expect(place.panel).toMatchObject({ width: 310, height: 150 });
    expect(place.panel.x + place.panel.width).toBe(place.area.x + place.area.width - 16);
    expect(place.panel.y).toBeGreaterThanOrEqual(place.area.y);
    expect(frontmost()).toBe(readerPid);
    expect(await reader.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow() !== null)).toBe(true);
    await readerPage.focus('textarea');
    run('osascript', '-e', 'tell application "System Events" to keystroke "abc"');
    await expect.poll(() => readerPage.inputValue('textarea')).toBe('abc');

    const panel = await panelPage(lucid.app);
    await panel.click('text=Play');
    await lucid.until((s) => s.phase === 'playing');
    await wait(1_300);
    shoot('orbit');
    expect(frontmost()).toBe(readerPid);
    // A real key press reaches Orbit, not the reader.
    run('osascript', '-e', 'tell application "System Events" to keystroke " "');
    await panel.waitForSelector('.orbit-dots [data-state=miss], .orbit-dots [data-state=hit]');
    run('osascript', '-e', 'tell application "System Events" to key code 53'); // Escape skips.
    await lucid.until((s) => s.phase === 'studying');
    await wait(900);
    shoot('after');
    expect(frontmost()).toBe(readerPid);
    run('osascript', '-e', 'tell application "System Events" to keystroke "d"');
    await expect.poll(() => readerPage.inputValue('textarea')).toBe('abcd');
  } finally {
    await reader.close();
    await lucid.app.close();
  }
});
