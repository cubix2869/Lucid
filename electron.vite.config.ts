import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import { resolve } from 'node:path';

// The diagnostics page exists only in development builds.
const development = process.env.LUCID_DEV_BUILD === '1' || process.argv.includes('dev');
const names = (...list: string[]): string[] => (development ? [...list, 'dev'] : list);
const entries = (folder: string, extension: string, list: string[]): Record<string, string> =>
  Object.fromEntries(list.map((name) => [name, resolve(import.meta.dirname, folder, `${name}.${extension}`)]));

export default defineConfig({
  main: {
    build: { rollupOptions: { input: { index: 'src/main/index.ts' } } },
  },
  preload: {
    build: {
      // Sandboxed preload scripts must be single CommonJS files.
      isolatedEntries: true,
      externalizeDeps: false,
      rollupOptions: {
        input: entries('src/preload', 'ts', names('main', 'panel', 'capture')),
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: 'src/renderer',
    plugins: [react()],
    build: {
      assetsInlineLimit: 0,
      modulePreload: { polyfill: false },
      rollupOptions: { input: entries('src/renderer', 'html', names('index', 'panel', 'capture')) },
    },
  },
});
