import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  nativeTheme,
  Notification,
  powerMonitor,
  powerSaveBlocker,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type WebContents,
} from 'electron';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import type { Reading } from '../core/detector';
import { scenarios, type ScenarioName } from '../core/simulation';
import type { FaceSample } from '../core/types';
import { config } from '../shared/config';
import { channels } from '../shared/ipc';
import type { Command, Diagnostics, Snapshot } from '../shared/types';
import { parseCommand, parseHistoryRequest } from '../shared/validate';
import { CaptureWindowCamera } from './camera';
import { SessionController, type CameraPort } from './controller';
import { applicationMenu, promptMenu, SessionTray, type MenuActions } from './menus';
import { blockedRequests, isAppUrl, pageUrl, registerScheme, secureSession } from './security';
import { SimulatedCamera } from './simulatedCamera';
import { Store } from './store';
import { createMainWindow, PanelWindow } from './windows';

// Development switches. A packaged app ignores all of them.
const development = !app.isPackaged;
const simulate = development && process.env.LUCID_SIMULATE === '1';
const speed = simulate ? Math.min(60, Math.max(1, Number(process.env.LUCID_SPEED) || 1)) : 1;
const diagnosticsEnabled = development && process.env.LUCID_DIAGNOSTICS === '1';

registerScheme();
nativeTheme.themeSource = 'dark';
// MediaPipe passes each frame through WebGL. Without a usable GPU, fall back to
// software. The switch is called unsafe because of web content, and Lucid loads
// only its own files.
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
// Chromium's own housekeeping would otherwise use the network.
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
if (simulate) app.setPath('userData', join(app.getPath('userData'), 'simulation'));

if (!app.requestSingleInstanceLock()) app.quit();
else void app.whenReady().then(run);

function run(): void {
  const now = (): number => performance.now() * speed;
  const store = new Store(app.getPath('userData'));
  const panel = new PanelWindow(() => controller.panelLost());
  let main: BrowserWindow | null = null;
  let mainPageVisible = false;
  let mainCrashedAt = -Infinity;
  /** Kept, because a notification that is garbage collected no longer hears clicks. */
  let notification: Notification | null = null;
  let diagnostics: BrowserWindow | null = null;
  let quitting = false;

  // Windows

  const openMain = (): BrowserWindow => {
    if (main && !main.isDestroyed()) return main;
    const window = createMainWindow();
    main = window;
    window.webContents.on('did-finish-load', () => {
      if (controller.snapshot().calibration || controller.snapshot().cameraTest) camera.connectPreview?.();
    });
    window.on('close', (event) => {
      if (quitting) return;
      if (!controller.hasSession) {
        endCameraTest();
        if (process.platform !== 'darwin') app.quit();
        return;
      }
      // The session goes on in the menu bar. Say so the first time.
      event.preventDefault();
      if (store.settings().closeExplained) hideMain();
      else controller.explainClose();
    });
    // The session lives in this process, so a fresh page picks up where it was.
    // One that crashes again at once waits until the user opens Lucid.
    window.webContents.on('render-process-gone', () => {
      mainPageVisible = false;
      if (quitting) return;
      endCameraTest();
      const crashedAt = performance.now();
      if (crashedAt - mainCrashedAt > 10_000) setImmediate(() => !window.isDestroyed() && window.webContents.reload());
      mainCrashedAt = crashedAt;
    });
    window.on('hide', endCameraTest);
    window.on('minimize', endCameraTest);
    window.on('closed', () => {
      if (main === window) main = null;
      mainPageVisible = false;
    });
    return window;
  };

  const showMain = (): void => {
    if (quitting) return;
    const window = openMain();
    if (window.isMinimized()) window.restore();
    if (window.webContents.isCrashed()) window.webContents.reload();
    // A new window shows itself once it has something to paint.
    if (window.webContents.isLoading()) return;
    window.show();
    window.focus();
  };

  /** Nobody can see a camera test in a hidden window, so close the camera. */
  const endCameraTest = (): void => {
    if (controller.snapshot().cameraTest) handle({ type: 'test-camera', on: false });
  };

  const hideMain = (): void => {
    const window = main;
    if (!window || window.isDestroyed()) return;
    if (!window.isFullScreen()) return window.hide();
    // Hiding a full-screen window would leave its empty Space behind.
    window.once('leave-full-screen', () => window.hide());
    window.setFullScreen(false);
  };

  const send = (contents: WebContents | null | undefined, channel: string, value: unknown): void => {
    if (contents && !contents.isDestroyed()) contents.send(channel, value);
  };

  // Camera

  const cameraEvents = {
    started: (token: number, devices = store.settings().devices) => controller.cameraStarted(token, devices),
    failed: (token: number, error: Parameters<SessionController['cameraFailed']>[1]) =>
      controller.cameraFailed(token, error),
    sample: (token: number, sample: FaceSample, inferenceMs: number) => {
      frameTimes.push(sample.t);
      if (frameTimes.length > 30) frameTimes.shift();
      lastInferenceMs = inferenceMs;
      if (diagnostics && controller.snapshot().phase !== 'studying') reportSample(sample, null);
      controller.cameraSample(token, sample);
    },
    previewTarget: () => (main && !main.isDestroyed() ? main.webContents : null),
  };
  const captureCamera = simulate ? null : new CaptureWindowCamera(now, cameraEvents, diagnosticsEnabled);
  const simulatedCamera = simulate ? new SimulatedCamera(now, speed, cameraEvents) : null;
  const camera: CameraPort & { connectPreview?(): void } = (captureCamera ?? simulatedCamera)!;

  secureSession(join(import.meta.dirname, '../renderer'), (contents) => captureCamera?.isCapturePage(contents) ?? false);

  // Session

  const controller = new SessionController({
    camera,
    surfaces: {
      mainVisible: () =>
        main !== null && !main.isDestroyed() && main.isVisible() && !main.isMinimized() && mainPageVisible,
      showMain,
      showPanel: () => panel.showPrompt(),
      focusPanelForGame: () => panel.focusForGame(),
      hidePanel: () => panel.hide(),
      notify: (title, body) => {
        if (!Notification.isSupported()) return;
        notification = new Notification({ title, body, silent: true });
        notification.on('click', showMain);
        notification.show();
      },
    },
    store,
    now,
    wallNow: () => Date.now(),
    newId: () => randomUUID(),
    onChange: (snapshot) => broadcast(snapshot),
    simulation: simulate,
  });

  const quit = (): void => app.quit();
  const actions: MenuActions = {
    send: (command) => handle(command),
    showLucid: showMain,
    openView: (view) => {
      showMain();
      const channel = view === 'history' ? channels.openHistory : channels.openSettings;
      const contents = main?.webContents;
      if (contents?.isLoading()) contents.once('did-finish-load', () => send(contents, channel, null));
      else send(contents, channel, null);
    },
    quit,
  };
  const tray = new SessionTray(actions);
  let ticker: NodeJS.Timeout | null = null;
  let blocker: number | null = null;
  let menuSignature = '';

  const handle = (command: Command): void => {
    controller.handle(command);
    if (command.type === 'close-notice-seen' && command.keep) hideMain();
  };

  const broadcast = (snapshot: Snapshot): void => {
    send(main?.webContents, channels.state, snapshot);
    if (controller.hasSession && snapshot.settings.cameraCues) panel.prepare();
    send(panel.contents, channels.state, snapshot);
    if (!controller.hasSession && !panel.visible) panel.destroy();
    updateMenus(snapshot);

    if (controller.needsTick && !ticker) ticker = setInterval(tick, config.session.tickMs / speed);
    if (!controller.needsTick && ticker) {
      clearInterval(ticker);
      ticker = null;
    }
    keepAwake(snapshot.phase === 'studying');
  };

  /**
   * Working on paper leaves the keyboard idle. Without this the display would
   * turn off, the Mac would lock, and the session would pause by itself. A
   * session that nobody seems to attend is let go.
   */
  const keepAwake = (studying: boolean): void => {
    const quietMs = Math.min(powerMonitor.getSystemIdleTime() * 1000, now() - controller.lastSign);
    const awake = studying && quietMs < config.session.keepAwakeMs;
    if (awake && blocker === null) blocker = powerSaveBlocker.start('prevent-display-sleep');
    if (!awake && blocker !== null) {
      powerSaveBlocker.stop(blocker);
      blocker = null;
    }
  };

  const updateMenus = (snapshot: Snapshot): void => {
    tray.update(snapshot, controller.hasSession);
    const signature = JSON.stringify([
      snapshot.phase,
      snapshot.writing,
      snapshot.muted,
      snapshot.camera.status,
      snapshot.settings.cameraCues,
    ]);
    if (signature === menuSignature) return;
    menuSignature = signature;
    Menu.setApplicationMenu(applicationMenu(snapshot, actions, developerMenu));
  };

  const tick = (): void => {
    controller.tick();
    keepAwake(controller.snapshot().phase === 'studying');
    if (controller.hasSession) tray.update(controller.snapshot(), true);
  };

  // Development diagnostics

  const frameTimes: number[] = [];
  let lastInferenceMs = 0;
  const reportSample = (sample: FaceSample, reading: Reading | null): void => {
    const span = frameTimes.length > 1 ? frameTimes[frameTimes.length - 1]! - frameTimes[0]! : 0;
    const decision = controller.lastDecision;
    const report: Diagnostics = {
      fps: span > 0 ? ((frameTimes.length - 1) * 1000) / span : 0,
      inferenceMs: lastInferenceMs,
      quality: sample.quality,
      reason: reading?.reason ?? null,
      ratioLeft: reading?.ratioLeft ?? NaN,
      ratioRight: reading?.ratioRight ?? NaN,
      blink: (sample.blinkLeft + sample.blinkRight) / 2,
      pitchDown: reading?.pitchDown ?? sample.pitch,
      drop: reading?.drop ?? NaN,
      yaw: sample.yaw,
      closed: reading?.closed ?? false,
      status: controller.snapshot().camera.status,
      episodes: controller.episodeCount,
      lastDecision: !decision ? 'none' : decision.show ? `shown (${decision.offer})` : `held back (${decision.reason})`,
    };
    send(diagnostics?.webContents, channels.diagnostics, report);
  };
  const openDiagnostics = (): void => {
    if (diagnostics && !diagnostics.isDestroyed()) return diagnostics.show();
    diagnostics = new BrowserWindow({
      width: 360,
      height: 620,
      title: 'Lucid diagnostics',
      backgroundColor: '#080A10',
      webPreferences: { preload: join(import.meta.dirname, '../preload/dev.cjs'), sandbox: true },
    });
    diagnostics.on('closed', () => (diagnostics = null));
    void diagnostics.loadURL(pageUrl('dev.html'));
  };
  const developerMenu = development
    ? [
        {
          label: 'Develop',
          submenu: [
            { label: 'Diagnostics', enabled: diagnosticsEnabled, click: openDiagnostics },
            { role: 'toggleDevTools' as const },
          ],
        },
      ]
    : [];
  if (diagnosticsEnabled) {
    controller.onReading = (reading, sample) => reportSample(sample, reading);
    ipcMain.on(channels.scenario, (event, name: ScenarioName) => {
      if (event.sender === diagnostics?.webContents && Object.hasOwn(scenarios, name)) simulatedCamera?.play(name);
    });
    openDiagnostics();
  }

  // Messages from pages. Only our own top-level pages are heard.

  const trusted = (event: IpcMainEvent | IpcMainInvokeEvent, ...allowed: (WebContents | null | undefined)[]): boolean =>
    allowed.includes(event.sender) &&
    event.senderFrame !== null &&
    event.senderFrame === event.sender.mainFrame &&
    isAppUrl(event.senderFrame.url);

  ipcMain.on(channels.command, (event, value: unknown) => {
    if (!trusted(event, main?.webContents, panel.contents)) return;
    const command = parseCommand(value);
    if (command) handle(command);
  });
  ipcMain.handle(channels.getState, (event) =>
    trusted(event, main?.webContents, panel.contents) ? controller.snapshot() : null,
  );
  ipcMain.handle(channels.history, (event, value: unknown) => {
    const request = trusted(event, main?.webContents) ? parseHistoryRequest(value) : null;
    if (!request) return [];
    if (request.type === 'rate') {
      store.rate(request.id, request.productivity);
      controller.recordChanged(request.id, request.productivity);
    } else if (request.type === 'delete') {
      store.delete(request.id);
      controller.recordChanged(request.id, undefined);
    } else if (request.type === 'clear') {
      const { summary } = controller.snapshot();
      store.clear();
      if (summary) controller.recordChanged(summary.record.id, undefined);
    }
    return store.history();
  });
  ipcMain.on(channels.visibility, (event, visible: unknown) => {
    if (!trusted(event, main?.webContents)) return;
    mainPageVisible = visible === true;
    if (!mainPageVisible) endCameraTest();
  });
  ipcMain.on(channels.promptMenu, (event, id: unknown) => {
    if (!trusted(event, main?.webContents, panel.contents)) return;
    const { prompt, writing } = controller.snapshot();
    if (!prompt || prompt.id !== id) return;
    handle({ type: 'prompt-hold', id: prompt.id });
    const window = BrowserWindow.fromWebContents(event.sender);
    if (window) promptMenu(handle, prompt.id, writing).popup({ window });
  });
  ipcMain.on(channels.openPrivacySettings, (event) => {
    if (!trusted(event, main?.webContents) || process.platform !== 'darwin') return;
    void shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Camera');
  });

  // System events

  powerMonitor.on('suspend', () => controller.systemPause());
  powerMonitor.on('lock-screen', () => controller.systemPause());
  // Another user has taken over the screen.
  powerMonitor.on('user-did-resign-active', () => controller.systemPause());
  app.on('second-instance', showMain);
  app.on('activate', showMain);
  app.on('window-all-closed', () => {
    // On macOS the app stays in the Dock, as usual.
  });
  app.on('before-quit', () => {
    if (quitting) return;
    quitting = true;
    controller.shutdown();
    if (ticker) clearInterval(ticker);
    if (blocker !== null) powerSaveBlocker.stop(blocker);
    tray.destroy();
    panel.destroy();
    diagnostics?.destroy();
  });

  updateMenus(controller.snapshot());
  openMain();

  if (development) {
    // For the end-to-end tests, which drive an unpackaged build.
    Object.assign(globalThis, { lucidTest: { controller, panel, blockedRequests } });
  }
}
