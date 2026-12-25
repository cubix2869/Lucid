import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { _electron, type ElectronApplication, type Page } from 'playwright';
import { expect, it } from 'vitest';
import { launch, panelPage, skipWaiting } from './app';

const run = (command: string, ...args: string[]): string => execFileSync(command, args, { encoding: 'utf8' });
/** Process id of the app that has the menu bar. */
const frontmost = (): number =>
  Number(
    run(
      'osascript',
      '-l',
      'JavaScript',
      '-e',
      "ObjC.import('AppKit'); $.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier",
    ),
  );
/** The windows on the screen, front to back, to explain a click that went astray. */
const windowsInFront = (): string =>
  run(
    'osascript',
    '-l',
    'JavaScript',
    '-e',
    `ObjC.import('CoreGraphics'); ObjC.import('AppKit');
    const list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(17, 0)));
    const front = $.NSWorkspace.sharedWorkspace.frontmostApplication.localizedName.js;
    'In front: ' + front + '. ' + list.slice(0, 12).map((w) =>
      w.kCGWindowOwnerName + ' ' + w.kCGWindowLayer + ' ' + Object.values(w.kCGWindowBounds).join(',')).join(' | ');`,
  );
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Clicks with the system's own mouse events, unlike Playwright's, which skip the window server. */
async function realClick(app: ElectronApplication, page: Page, selector: string): Promise<void> {
  const box = (await page.locator(selector).boundingBox())!;
  const frame = await (await app.browserWindow(page)).evaluate((w: Electron.BrowserWindow) => w.getContentBounds());
  const x = Math.round(frame.x + box.x + box.width / 2);
  const y = Math.round(frame.y + box.y + box.height / 2);
  // Moved, pressed and released.
  const script = `ObjC.import('CoreGraphics');
    for (const type of [5, 1, 2]) {
      $.CGEventPost(0, $.CGEventCreateMouseEvent(null, type, { x: ${x}, y: ${y} }, 0));
      delay(0.12);
    }`;
  run('osascript', '-l', 'JavaScript', '-e', script);
}

it.runIf(process.platform === 'darwin')('real clicks reach every control near the title bar', async () => {
  const { app, window, until } = await launch({ camera: 'simulated' });
  try {
    await app.evaluate(({ app: electron, BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows().find((w) => w.title === 'Lucid')!;
      main.setBounds({ x: 60, y: 60, width: 520, height: 560 });
      electron.focus({ steal: true });
    });
    await wait(800);
    for (const name of ['Settings', 'History']) {
      await realClick(app, window, `.titlebar-actions [aria-label=${name}]`);
      await window.waitForSelector(`dialog[open][aria-label=${name}]`, { timeout: 5_000 });
      await wait(400);
      await realClick(app, window, 'dialog[open] [aria-label=Close]');
      await window.waitForSelector(`dialog[open]`, { state: 'detached', timeout: 5_000 });
    }
    await realClick(app, window, 'text=Start session');
    await until((s) => s.phase === 'calibrating');
    console.log(windowsInFront());
  } catch (error) {
    console.log(windowsInFront());
    throw error;
  } finally {
    await app.close();
  }
});

it.runIf(process.platform === 'darwin')('closing a full-screen window during a session hides it', async () => {
  const { app, window, until, snapshot } = await launch({ camera: 'simulated' });
  try {
    await window.click('text=Start session');
    await window.click('text=Allow camera');
    await until((s) => s.phase === 'studying');
    const main = await app.browserWindow(window);
    await main.evaluate((w: Electron.BrowserWindow) => w.setFullScreen(true));
    await expect.poll(() => main.evaluate((w: Electron.BrowserWindow) => w.isFullScreen()), { timeout: 5_000 }).toBe(true);
    await wait(1_000);
    await main.evaluate((w: Electron.BrowserWindow) => w.close());
    await window.click('text=Got it');
    await expect
      .poll(() => main.evaluate((w: Electron.BrowserWindow) => [w.isFullScreen(), w.isVisible()]), { timeout: 8_000 })
      .toEqual([false, false]);
    expect((await snapshot()).phase).toBe('studying');
  } finally {
    await app.close();
  }
});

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
    // A real click, since that is what could bring Lucid forward.
    await realClick(lucid.app, panel, 'text=Play');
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
