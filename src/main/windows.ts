import { BrowserWindow, screen } from 'electron';
import { join } from 'node:path';
import { preventActivation } from './nonActivating';
import { pageUrl } from './security';

const preload = (name: string): string => join(import.meta.dirname, `../preload/${name}.cjs`);

const webPreferences = (name: string): Electron.WebPreferences => ({
  preload: preload(name),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  spellcheck: false,
});

export function createMainWindow(): BrowserWindow {
  const { workAreaSize } = screen.getPrimaryDisplay();
  const window = new BrowserWindow({
    width: Math.min(760, workAreaSize.width),
    height: Math.min(760, workAreaSize.height),
    minWidth: 420,
    minHeight: 540,
    show: false,
    title: 'Lucid',
    backgroundColor: '#080A10',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 20, y: 22 },
    autoHideMenuBar: true,
    webPreferences: webPreferences('main'),
  });
  window.once('ready-to-show', () => window.show());
  void window.loadURL(pageUrl('index.html'));
  return window;
}

const PROMPT_SIZE = { width: 310, height: 150 };
const GAME_SIZE = { width: 320, height: 340 };
const MARGIN = 16;

interface Size {
  width: number;
  height: number;
}

/** Upper right of a display, clear of the menu bar, the notch and the Dock. */
function corner({ workArea }: Electron.Display, { width, height }: Size): Electron.Rectangle {
  return {
    x: Math.round(workArea.x + workArea.width - width - MARGIN),
    y: Math.round(workArea.y + MARGIN),
    width,
    height,
  };
}

/**
 * The small card in the corner of the screen.
 *
 * On macOS it is a non-activating NSPanel: it can be clicked, and even take the
 * keyboard for Orbit, without bringing Lucid forward. When it closes, the app
 * underneath still is the active one and gets its keyboard back.
 */
export class PanelWindow {
  private window: BrowserWindow | null = null;
  private loaded = false;
  private fade: NodeJS.Timeout | null = null;
  private followsDisplays = false;

  /** `onLost` runs after the card's page has crashed. The next prepare() makes a new card. */
  constructor(private readonly onLost: () => void) {}

  /** A display was unplugged, or its work area changed, perhaps because the Dock came out. */
  private readonly reposition = (): void => {
    if (this.visible) this.resize(this.window!.getBounds());
  };

  /** Loads the panel out of sight, so that a prompt can appear at once. */
  prepare(): void {
    if (this.window && !this.window.isDestroyed()) return;
    this.loaded = false;
    const window = new BrowserWindow({
      ...PROMPT_SIZE,
      type: process.platform === 'darwin' ? 'panel' : undefined,
      show: false,
      frame: false,
      transparent: true,
      hasShadow: true,
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,
      alwaysOnTop: true,
      hiddenInMissionControl: true,
      acceptFirstMouse: true,
      title: 'Lucid prompt',
      webPreferences: webPreferences('panel'),
    });
    window.setAlwaysOnTop(true, 'floating');
    // Appear on the current Space, over full-screen apps too, and never cause a
    // switch. The process type stays as it is, or the Dock icon would vanish.
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    preventActivation(window);
    window.webContents.on('did-finish-load', () => (this.loaded = true));
    window.webContents.on('render-process-gone', () => {
      setImmediate(() => {
        if (this.window !== window) return;
        this.destroy();
        this.onLost();
      });
    });
    window.on('closed', () => {
      if (this.window === window) this.window = null;
    });
    void window.loadURL(pageUrl('panel.html'));
    this.window = window;
    if (!this.followsDisplays) {
      this.followsDisplays = true;
      screen.on('display-removed', this.reposition);
      screen.on('display-metrics-changed', this.reposition);
    }
  }

  get contents(): Electron.WebContents | null {
    return this.window && !this.window.isDestroyed() ? this.window.webContents : null;
  }

  get visible(): boolean {
    return this.window !== null && !this.window.isDestroyed() && this.window.isVisible();
  }

  /** Shows the prompt without activating it. False if that is not possible. */
  showPrompt(): boolean {
    const { window } = this;
    if (!window || window.isDestroyed() || !this.loaded || window.webContents.isCrashed()) return false;
    try {
      this.stopFade();
      window.setFocusable(false);
      const pointer = screen.getCursorScreenPoint();
      window.setBounds(corner(screen.getDisplayNearestPoint(pointer), PROMPT_SIZE));
      window.setOpacity(1);
      window.showInactive();
      return window.isVisible();
    } catch {
      return false;
    }
  }

  focusForGame(): void {
    const { window } = this;
    if (!window || window.isDestroyed()) return;
    this.stopFade();
    this.resize(GAME_SIZE);
    window.setFocusable(true);
    window.show();
    window.focus();
    window.webContents.focus();
  }

  /** Fades out, then hides. The keyboard goes back to the previous app. */
  hide(): void {
    const { window } = this;
    if (!window || window.isDestroyed() || !window.isVisible() || this.fade) return;
    let opacity = 1;
    this.fade = setInterval(() => {
      opacity -= 0.12;
      if (window.isDestroyed()) return this.stopFade();
      if (opacity > 0) return window.setOpacity(opacity);
      this.stopFade();
      window.hide();
      window.setFocusable(false);
    }, 16);
  }

  destroy(): void {
    this.stopFade();
    if (this.window && !this.window.isDestroyed()) this.window.destroy();
    this.window = null;
  }

  private stopFade(): void {
    if (this.fade) clearInterval(this.fade);
    this.fade = null;
  }

  /** Keeps to the display it is on, or to the nearest one if that is gone. */
  private resize(size: Size): void {
    const window = this.window!;
    window.setBounds(corner(screen.getDisplayMatching(window.getBounds()), size));
  }
}
