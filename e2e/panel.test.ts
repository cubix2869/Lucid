import { expect, it } from 'vitest';
import { launch, panelPage } from './app';

/** A MacBook with a notch, and a larger display to its left. */
const laptop = { x: 0, y: 38, width: 1512, height: 944 };
const external = { x: -2560, y: -300, width: 2560, height: 1415 };

it('keeps the card on its own display when displays and the Dock change', async () => {
  const { app, window, until, errors } = await launch({ camera: 'simulated' });
  try {
    await window.click('text=Start session');
    await window.click('text=Allow camera');
    await until((s) => s.phase === 'studying');
    await panelPage(app);

    /** Pretends that these displays exist, and records where the card would go. */
    const arrange = (areas: Electron.Rectangle[], pointer: Electron.Point): Promise<void> =>
      app.evaluate(
        ({ screen, BrowserWindow }, [workAreas, point]) => {
          const card = BrowserWindow.getAllWindows().find((w) => w.title === 'Lucid prompt')!;
          const state = globalThis as unknown as { place: Electron.Rectangle | undefined };
          const near = (p: Electron.Point) =>
            [...workAreas]
              .map((workArea) => {
                const dx = Math.max(workArea.x - p.x, 0, p.x - (workArea.x + workArea.width));
                const dy = Math.max(workArea.y - p.y, 0, p.y - (workArea.y + workArea.height));
                return { workArea, away: Math.hypot(dx, dy) };
              })
              .sort((a, b) => a.away - b.away)[0] as unknown as Electron.Display;
          screen.getCursorScreenPoint = () => point;
          screen.getDisplayNearestPoint = near;
          screen.getDisplayMatching = (r) => near({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
          card.setBounds = (bounds) => void (state.place = bounds as Electron.Rectangle);
          card.getBounds = () => state.place ?? { x: 0, y: 0, width: 310, height: 150 };
        },
        [areas, pointer] as const,
      );
    const place = () => app.evaluate(() => (globalThis as unknown as { place: Electron.Rectangle }).place);
    const change = (event: 'display-metrics-changed' | 'display-removed') =>
      app.evaluate(({ screen }, name) => void screen.emit(name), event);

    const pointerLeft = { x: -900, y: 500 };
    const pointerRight = { x: 700, y: 500 };
    await arrange([laptop, external], pointerLeft);
    await app.evaluate(() => void globalThis.lucidTest.panel.showPrompt());
    expect(await place()).toEqual({ x: -326, y: -284, width: 310, height: 150 });

    // The pointer has moved to the laptop, and the Dock comes out on the right.
    await arrange([laptop, { ...external, width: 2480 }], pointerRight);
    await change('display-metrics-changed');
    expect(await place()).toEqual({ x: -406, y: -284, width: 310, height: 150 });
    await app.evaluate(() => globalThis.lucidTest.panel.focusForGame());
    expect(await place()).toEqual({ x: -416, y: -284, width: 320, height: 340 });

    // The external display is unplugged. The game goes on, below the notch.
    await arrange([laptop], pointerRight);
    await change('display-removed');
    expect(await place()).toEqual({ x: 1176, y: 54, width: 320, height: 340 });
    expect(errors).toEqual([]);
  } finally {
    await app.close();
  }
});
