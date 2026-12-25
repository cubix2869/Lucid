import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from 'playwright';
import { expect, it } from 'vitest';
import { faceVideo } from './app';

/**
 * The packaged app on its own, through its interface only: the model loads from
 * inside the bundle and finds the face. Set LUCID_APP to the executable.
 */
const executablePath = process.env.LUCID_APP;

it.runIf(executablePath)('the packaged app calibrates with its bundled model', async () => {
  const app = await _electron.launch({
    executablePath,
    args: [
      ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
      `--user-data-dir=${mkdtempSync(join(tmpdir(), 'lucid-packaged-'))}`,
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-video-capture=${faceVideo}`,
      // Every host name fails to resolve, so nothing can come from a network.
      '--host-resolver-rules=MAP * ~NOTFOUND',
    ],
  });
  let complaints = '';
  app.process().stderr?.on('data', (data) => (complaints += data));
  try {
    const window = await app.firstWindow();
    await window.click('text=Start session');
    await window.click('text=Allow camera');
    await window.waitForSelector('text=Watching for long blinks', { timeout: 40_000 });
    expect(await app.evaluate(({ app: electron }) => electron.isPackaged)).toBe(true);
    expect(await window.evaluate(() => 'require' in globalThis || 'process' in globalThis)).toBe(false);
    // The panel has been prepared by now, with the help of a native library.
    expect(complaints).not.toMatch(/activating Lucid/);
  } finally {
    await app.close();
  }
});
