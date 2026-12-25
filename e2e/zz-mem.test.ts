import { execFileSync } from 'node:child_process';
import { it } from 'vitest';
import { launch } from './app';
it('mem', async () => {
  const { app, window, until } = await launch({ camera: 'video' });
  await window.click('text=Start session'); await window.click('text=Allow camera');
  await until((s) => s.phase === 'studying', 90_000);
  const at = Date.now();
  for (let i = 0; i < 6; i++) {
    await new Promise((x) => setTimeout(x, 15_000));
    const r = await app.evaluate(({ app: a, webContents }) => {
      const pid = webContents.getAllWebContents().find((c) => c.getURL().includes('capture.html'))!.getOSProcessId();
      return { pid, all: a.getAppMetrics().map((m) => `${m.pid === pid ? 'CAPTURE' : (m.name ?? m.type)} ${Math.round(m.memory.workingSetSize / 1024)}MB ${m.cpu.percentCPUUsage.toFixed(0)}%`) };
    });
    console.log('MEM', Math.round((Date.now() - at) / 1000), r.all.join(' | '));
    if (process.platform === 'darwin' && (i === 1 || i === 5)) {
      try { console.log(execFileSync('footprint', [String(r.pid)], { encoding: 'utf8' }).split('\n').slice(0, 40).map((l) => 'FOOT ' + l).join('\n')); } catch (e) { console.log('FOOT failed', String(e).slice(0, 200)); }
    }
  }
  await app.close();
}, 250_000);
