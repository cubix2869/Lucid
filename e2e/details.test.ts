import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import type { Snapshot } from '../src/shared/types';
import { launch, type LucidApp } from './app';

/** The small promises of the interface: keys, focus, and saying the right thing. */

const focused = ({ window }: LucidApp) => window.evaluate(() => document.activeElement?.textContent);

/** Shows a state that would take long to reach. */
const pretend = async ({ app, snapshot }: LucidApp, change: Partial<Snapshot>): Promise<void> => {
  const state = { ...(await snapshot()), ...change };
  await app.evaluate(({ BrowserWindow }, next) => {
    BrowserWindow.getAllWindows()
      .find((w) => w.title === 'Lucid')!
      .webContents.send('lucid:state', next);
  }, state);
};

it('edits the goal with the keyboard: Enter saves, Escape does not, and the focus returns', async () => {
  const lucid = await launch({ camera: 'none' });
  const { app, window, snapshot, errors } = lucid;
  try {
    await window.click('.goal-button');
    await window.keyboard.type('Never mind');
    await window.keyboard.press('Escape');
    await window.waitForSelector('.goal-button >> text=Add a goal');
    expect(await focused(lucid)).toBe('Add a goal');
    expect((await snapshot()).goal).toBe('');

    await window.keyboard.press('Enter');
    await window.waitForSelector('.goal-input');
    await window.keyboard.type('Read chapter 3');
    await window.keyboard.press('Enter');
    await window.waitForSelector('.goal-button >> text=Read chapter 3');
    expect(await focused(lucid)).toBe('Read chapter 3');
    // Enter did not press anything else on its way.
    expect(await snapshot()).toMatchObject({ goal: 'Read chapter 3', phase: 'idle' });
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

it('leaves Orbit with Escape, and does not take a held key for a tap', async () => {
  const { app, window, errors } = await launch({ camera: 'none' });
  try {
    await window.click('[aria-label=Settings]');
    await window.click('text=Try Orbit');
    await window.waitForSelector('.orbit-target');
    await window.waitForTimeout(1_200);
    await window.evaluate(() =>
      globalThis.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', repeat: true, bubbles: true })),
    );
    await window.waitForTimeout(150);
    expect(await window.locator('.orbit-dots [data-state=miss], .orbit-dots [data-state=hit]').count()).toBe(0);
    await window.keyboard.press('Escape');
    // At once, and not when the game would have ended by itself.
    await window.waitForSelector('text=Start session', { timeout: 1_500 });
    expect(await window.locator('.orbit').count()).toBe(0);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

it('deletes the session that was asked about, after a question that Escape takes back', async () => {
  const data = mkdtempSync(join(tmpdir(), 'lucid-e2e-'));
  const records = ['First', 'Second', 'Third'].map((goal, i) => ({
    ...{ schema: 1, id: goal, goal, activeMs: 1.5e6, observedMs: 0, flaggedMs: 0, cameraUsed: false },
    ...{ cueTimes: [], resets: 0, productivity: 50, startedAt: 1.7e12 - i * 1e7, endedAt: 1.7e12 - i * 1e7 + 1.5e6 },
  }));
  writeFileSync(join(data, 'history.json'), JSON.stringify({ schema: 1, records }));
  const lucid = await launch({ camera: 'none', data });
  const { app, window, errors } = lucid;
  try {
    await window.click('[aria-label=History]');
    await window.click('.history-row:has-text("Second")');
    await window.click('[aria-label="Delete session"]');
    await window.waitForSelector('text=Delete this session?');
    await window.keyboard.press('Escape');
    await window.waitForSelector('[aria-label="Delete session"]');
    expect(await window.locator('dialog.sheet[open]').count()).toBe(1);
    expect(await window.evaluate(() => document.activeElement?.ariaLabel)).toBe('Delete session');

    await window.click('[aria-label="Delete session"]');
    await window.click('.confirm button:text-is("Delete")');
    await expect.poll(() => window.locator('.history-goal > span').allTextContents()).toEqual(['First', 'Third']);
    const saved = JSON.parse(readFileSync(join(data, 'history.json'), 'utf8')) as { records: { id: string }[] };
    expect(saved.records.map((r) => r.id)).toEqual(['First', 'Third']);

    // A click beside the sheet closes it.
    await window.mouse.click(8, 400);
    await expect.poll(() => window.locator('dialog.sheet[open]').count()).toBe(0);
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});

it('says what fits the moment', async () => {
  const lucid = await launch({ camera: 'none' });
  const { app, window, until, errors } = lucid;
  try {
    await window.click('[aria-label="Camera cues"]');
    await window.click('text=Start session');
    const { settings } = await until((s) => s.phase === 'studying');

    // After repeated prompts Lucid suggests a real break, and no game.
    const prompt = { id: 1, kind: 'long-closure', offer: 'break', surface: 'main' } as const;
    await pretend(lucid, { prompt });
    await window.waitForSelector('text=Time for a real break?');
    expect(await window.locator('.prompt-actions button').allTextContents()).toEqual(['Take a break', 'Dismiss']);
    await pretend(lucid, { prompt: { ...prompt, offer: 'reset' } });
    await window.waitForSelector('text=Quick reset?');
    expect(await window.locator('.prompt-actions button').count()).toBe(3);

    // A refused camera leads to System Settings.
    await pretend(lucid, {
      settings: { ...settings, cameraCues: true },
      camera: { status: 'failed', error: 'denied' },
    });
    await window.waitForSelector('.status-line >> text=Try again');
    expect(await window.textContent('.status-line')).not.toContain('Camera off');
    await window.click('[aria-label=Settings]');
    await window.waitForSelector('text=Open System Settings');
    await window.keyboard.press('Escape');

    // A page that is covered or minimized is not a place for a prompt.
    const mainVisible = () =>
      app.evaluate(() => {
        const { ports } = globalThis.lucidTest.controller as unknown as {
          ports: { surfaces: { mainVisible(): boolean } };
        };
        return ports.surfaces.mainVisible();
      });
    await expect.poll(mainVisible).toBe(true);
    await window.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect.poll(mainVisible).toBe(false);

    await window.click('text=End');
    await window.click('text=Skip');
    await window.waitForSelector('text=Sessions under 10 seconds aren’t kept in History.');
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});
