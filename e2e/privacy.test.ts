import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import type { FaceSample } from '../src/core/types';
import { launch, skipWaiting } from './app';

/** Every file below a folder, as raw bytes. */
function contents(folder: string): { name: string; bytes: Buffer }[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .map((name) => ({ name, bytes: readFileSync(name) }));
}

it('leaves no pictures or eye measurements on disk or in the output', async () => {
  const { app, window, until, send, data } = await launch({ camera: 'video' });
  let output = '';
  app.process().stdout?.on('data', (chunk) => (output += chunk));
  app.process().stderr?.on('data', (chunk) => (output += chunk));
  await window.click('text=Start session');
  await window.click('text=Allow camera');
  await until((s) => s.phase === 'studying', 40_000);
  await skipWaiting(app);
  await app.evaluate(() => {
    const samples: FaceSample[] = (globalThis.lucidTest.samples = []);
    globalThis.lucidTest.controller.onReading = (_, sample) => samples.push(sample);
  });
  await window.waitForTimeout(8_000);
  const samples = (await app.evaluate(() => globalThis.lucidTest.samples!)) as FaceSample[];
  const page = app.windows().find((p) => p.url().includes('capture.html'))!;
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  await send({ type: 'end' });
  await app.close();

  const measured = samples.filter((s) => s.quality === 'ok').flatMap((s) => [s.earLeft, s.blinkLeft, s.pitch, s.centerX]);
  expect(measured.length).toBeGreaterThan(100);
  const files = contents(data);
  const texts = [output, ...files.map((f) => f.bytes.toString('latin1'))];
  const leaked = measured.map(String).filter((value) => value.length > 8 && texts.some((text) => text.includes(value)));
  expect(leaked).toEqual([]);
  const pictures = files.filter(({ bytes }) =>
    [Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('\x89PNG', 'latin1'), Buffer.from('WEBPVP8')].some((mark) => bytes.includes(mark)),
  );
  expect(pictures.map((f) => f.name)).toEqual([]);

  // What is kept is the short summary that the interface shows.
  const [record] = JSON.parse(readFileSync(join(data, 'history.json'), 'utf8')).records;
  expect(Object.keys(record).sort()).toEqual([
    'activeMs', 'cameraUsed', 'cueTimes', 'endedAt', 'flaggedMs', 'goal', 'id',
    'observedMs', 'productivity', 'resets', 'schema', 'startedAt',
  ]);
});

it('refuses the network, other permissions, navigation and malformed messages', async () => {
  const { app, window, until, snapshot } = await launch({ camera: 'video' });
  try {
    await window.click('text=Start session');
    await window.click('text=Allow camera');
    await until((s) => s.phase === 'studying', 40_000);
    const capture = app.windows().find((p) => p.url().includes('capture.html'))!;

    const attempts = (): Promise<Record<string, string>> =>
      (async () => {
        const outcome = async (attempt: () => Promise<unknown>): Promise<string> => {
          const late = new Promise((resolve) => setTimeout(resolve, 1_500, 'no answer'));
          try {
            return String(await Promise.race([attempt().then((v) => `allowed ${String(v)}`), late]));
          } catch {
            return 'refused';
          }
        };
        const media = (constraints: MediaStreamConstraints) =>
          outcome(async () => {
            const stream = await navigator.mediaDevices.getUserMedia(constraints);
            stream.getTracks().forEach((track) => track.stop());
          });
        return {
          fetch: await outcome(() => fetch('https://example.com/')),
          beaconSocket: await outcome(
            () => new Promise((resolve, reject) => {
              const socket = new WebSocket('wss://example.com/');
              socket.onopen = resolve;
              socket.onerror = reject;
            }),
          ),
          camera: await media({ video: true }),
          microphone: await media({ audio: true }),
          both: await media({ audio: true, video: true }),
          screen: await outcome(() => navigator.mediaDevices.getDisplayMedia()),
          location: await outcome(() => new Promise((yes, no) => navigator.geolocation.getCurrentPosition(yes, no))),
          clipboard: await outcome(() => navigator.clipboard.readText()),
          notifications: (await Notification.requestPermission()) === 'granted' ? 'allowed' : 'refused',
          popup: globalThis.open('https://example.com/') === null ? 'refused' : 'allowed',
          files: await outcome(async () => {
            const response = await fetch('lucid://app/../../../package.json');
            if (!response.ok) throw new Error();
          }),
        };
      })();
    const refused = (results: Record<string, string>): string[] =>
      Object.entries(results).filter(([, v]) => v !== 'refused').map(([name, v]) => `${name}: ${v}`);
    expect(refused(await window.evaluate(attempts))).toEqual([]);
    // Even the page that holds the camera gets nothing else.
    expect(refused(await capture.evaluate(attempts))).toEqual(['camera: allowed undefined']);

    const address = window.url();
    await window.evaluate(() => void (location.href = 'https://example.com/'));
    await window.waitForTimeout(300);
    expect(window.url()).toBe(address);

    // Nothing below is a command that Lucid knows, so nothing may change.
    const before = await snapshot();
    await window.evaluate(() => {
      const send = globalThis.window.lucid.send as (value: unknown) => void;
      for (const value of [null, 'end', [], { type: '__proto__' }, { type: 'constructor' }, { type: 'set-goal' },
        { type: 'set-goal', goal: 'x'.repeat(5_000) }, { type: 'prompt-play', id: '1' }]) send(value);
    });
    await window.waitForTimeout(300);
    const after = await snapshot();
    expect({ phase: after.phase, goal: after.goal, settings: after.settings }).toEqual({
      phase: before.phase, goal: before.goal, settings: before.settings,
    });
  } finally {
    await app.close();
  }
});
