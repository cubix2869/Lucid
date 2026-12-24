// Redraws the app icon and the menu bar icon from the halo motif. The results
// are committed, so this is only needed after a change to the drawing.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const root = join(import.meta.dirname, '..');
const server = await createServer({ root: join(root, 'src/renderer'), configFile: false, server: { port: 5199 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const page = await browser.newPage({ deviceScaleFactor: 1 });
await page.route('**/blank', (route) => route.fulfill({ contentType: 'text/html', body: '' }));
await page.goto('http://localhost:5199/blank');

const images = await page.evaluate(async () => {
  const { drawGlow, drawRibbon } = await import('/shared/ribbon.ts');
  const make = (size) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
    return { canvas, ctx: canvas.getContext('2d') };
  };
  const encode = (canvas) => canvas.toDataURL('image/png').split(',')[1];

  // App icon: 824 px tile on a 1024 px canvas, as macOS icons are drawn.
  const { canvas, ctx } = make(1024);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.35)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 10;
  const tile = new Path2D();
  tile.roundRect(100, 100, 824, 824, 186);
  const fill = ctx.createLinearGradient(100, 100, 924, 924);
  fill.addColorStop(0, '#1a1e2e');
  fill.addColorStop(1, '#080a10');
  ctx.fillStyle = fill;
  ctx.fill(tile);
  ctx.restore();
  ctx.save();
  ctx.clip(tile);
  const ring = make(1024);
  drawGlow(ring.ctx, 512, 252, 44, 0.75);
  drawRibbon(ring.ctx, 512, { radius: 252, spread: 40, strands: 26, seed: 0.6, twists: 3, opacity: 0.75, lineWidth: 3 });
  ctx.drawImage(ring.canvas, 0, 0);
  // The resting eyelid from the word mark.
  ctx.lineCap = 'round';
  ctx.lineWidth = 17;
  ctx.strokeStyle = '#BEE7E8';
  ctx.beginPath();
  ctx.moveTo(397, 492);
  ctx.bezierCurveTo(446, 573, 578, 573, 627, 492);
  ctx.stroke();
  ctx.lineWidth = 14;
  ctx.strokeStyle = 'rgba(180,185,255,.65)';
  ctx.beginPath();
  ctx.moveTo(429, 560);
  ctx.bezierCurveTo(482, 612, 542, 612, 595, 560);
  ctx.stroke();
  ctx.restore();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,255,255,.1)';
  ctx.stroke(tile);

  // Menu bar template: black with alpha, 18 pt.
  const tray = (scale) => {
    const t = make(18 * scale);
    t.ctx.scale(scale, scale);
    t.ctx.lineCap = 'round';
    t.ctx.lineWidth = 1.5;
    t.ctx.beginPath();
    t.ctx.arc(9, 9, 7, 0, Math.PI * 2);
    t.ctx.stroke();
    t.ctx.beginPath();
    t.ctx.moveTo(5.6, 8.6);
    t.ctx.bezierCurveTo(7, 11.2, 11, 11.2, 12.4, 8.6);
    t.ctx.stroke();
    return encode(t.canvas);
  };
  return { icon: encode(canvas), tray1: tray(1), tray2: tray(2) };
});
await browser.close();
await server.close();

mkdirSync(join(root, 'assets/tray'), { recursive: true });
const save = (path, data) => writeFileSync(join(root, path), Buffer.from(data, 'base64'));
save('build/icon.png', images.icon);
save('assets/tray/lucidTemplate.png', images.tray1);
save('assets/tray/lucidTemplate@2x.png', images.tray2);
