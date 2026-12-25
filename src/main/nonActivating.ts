import type { BrowserWindow } from 'electron';
import { createRequire } from 'node:module';

/**
 * Stops a click on the panel from bringing Lucid forward.
 *
 * Electron gives its panels the non-activating style after they are created,
 * but AppKit tells the window server about that style only during creation. On
 * macOS 27 a click therefore activates the app (electron/electron#53889). This
 * sets the missing flag through AppKit's own method. The method is private, so
 * it is looked up first, and without it the panel still works as before.
 *
 * Once Electron does this by itself, delete this file and the koffi dependency.
 */
let setFlag: ((window: BrowserWindow) => boolean) | null = null;

function connect(): (window: BrowserWindow) => boolean {
  // Loaded only on a Mac, and only when the first panel is needed.
  const koffi = createRequire(import.meta.url)('koffi') as typeof import('koffi');
  const objc = koffi.load('/usr/lib/libobjc.A.dylib');
  const selector = objc.func('void *sel_registerName(const char *name)');
  const id = 'void *';
  // One C function, declared once for each shape of call.
  const get = objc.func('objc_msgSend', id, [id, id]);
  const ask = objc.func('objc_msgSend', 'bool', [id, id, id]);
  const set = objc.func('objc_msgSend', 'void', [id, id, 'bool']);
  return (window) => {
    const view: unknown = koffi.decode(window.getNativeWindowHandle(), id);
    const native: unknown = view && get(view, selector('window'));
    const method: unknown = selector('_setPreventsActivation:');
    if (!native || !ask(native, selector('respondsToSelector:'), method)) return false;
    set(native, method, true);
    return true;
  };
}

export function preventActivation(window: BrowserWindow): void {
  if (process.platform !== 'darwin') return;
  try {
    setFlag ??= connect();
    if (!setFlag(window)) console.error('This macOS cannot keep the panel from activating Lucid');
  } catch (error) {
    console.error('Could not keep the panel from activating Lucid', error);
  }
}
