// Renders a synthetic camera feed: a 3D head that blinks, closes its eyes,
// looks down and leaves. The end-to-end test plays it through Chromium's fake
// camera, so the real model sees a face without anyone sitting there.
//
//   node e2e/face-video.mjs [output folder]
//
// The head is a morph-target sample from the three.js repository. It is
// downloaded on first use, kept out of the repository and never shipped.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const root = join(import.meta.dirname, '..');
const out = process.argv[2] ?? join(root, 'e2e/.cache');
const video = join(out, 'face.y4m');
export const FPS = 12;
export const LOOP_SECONDS = 50;
const HEAD_SHA256 = '6bfce6d0fcbb5839f5102b79733007859fef7c5df6d9eb49e2264542810b5f64';

if (existsSync(video)) process.exit(0);
mkdirSync(out, { recursive: true });
const head = join(out, 'facecap.glb');
if (!existsSync(head)) {
  const { version } = JSON.parse(readFileSync(join(root, 'node_modules/three/package.json'), 'utf8'));
  const url = `https://raw.githubusercontent.com/mrdoob/three.js/r${version.split('.')[1]}/examples/models/gltf/facecap.glb`;
  // curl honours proxy settings on every platform that runs this.
  const data = execFileSync('curl', ['-sfL', url], { maxBuffer: 1e8 });
  if (createHash('sha256').update(data).digest('hex') !== HEAD_SHA256) throw new Error('Unexpected head model');
  writeFileSync(head, data);
}

const server = await createServer({
  root,
  configFile: false,
  logLevel: 'error',
  server: { port: 5198, watch: null, fs: { strict: false } },
  optimizeDeps: { include: ['three'], noDiscovery: true },
});
await server.listen();
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

const frames = join(out, 'frames');
rmSync(frames, { recursive: true, force: true });
mkdirSync(frames);
const total = FPS * LOOP_SECONDS;
const workers = 3;
await Promise.all(
  Array.from({ length: workers }, async (_, worker) => {
    const page = await browser.newPage();
    page.on('pageerror', (error) => console.error(error));
    await page.goto(`http://localhost:5198/e2e/face.html?head=/@fs${head}`);
    await page.waitForFunction('window.ready', undefined, { timeout: 60_000 });
    for (let i = worker; i < total; i += workers) {
      const data = await page.evaluate((t) => window.frameAt(t), i / FPS);
      writeFileSync(join(frames, `${String(i).padStart(5, '0')}.jpg`), Buffer.from(data, 'base64'));
    }
  }),
);
await browser.close();
await server.close();
execFileSync('ffmpeg', [
  '-loglevel', 'error', '-y', '-framerate', String(FPS), '-i', join(frames, '%05d.jpg'),
  // Sensor noise, without which the feed would rightly be called frozen.
  '-vf', 'noise=alls=5:allf=t', '-pix_fmt', 'yuv420p', video,
]);
rmSync(frames, { recursive: true });
console.log(video);
