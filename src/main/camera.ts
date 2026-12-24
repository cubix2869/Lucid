import { app, BrowserWindow, ipcMain, MessageChannelMain, systemPreferences, type WebContents } from 'electron';
import { join } from 'node:path';
import type { FaceSample } from '../core/types';
import { config } from '../shared/config';
import { channels, type CaptureEvent, type CaptureOptions } from '../shared/ipc';
import type { CameraDevice, CameraError } from '../shared/types';
import { parseCaptureEvent } from '../shared/validate';
import type { CameraPort } from './controller';
import { isAppUrl, pageUrl } from './security';

interface Capture {
  token: number;
  window: BrowserWindow | null;
  options: CaptureOptions;
  inference: boolean;
  /** Smallest difference seen between this clock and the capture page's. */
  clockOffset: number;
  startup: NodeJS.Timeout | null;
}

interface CameraEvents {
  started(token: number, devices: CameraDevice[]): void;
  failed(token: number, error: CameraError): void;
  sample(token: number, sample: FaceSample, inferenceMs: number): void;
  /** The window that shows the alignment preview, if it is open. */
  previewTarget(): WebContents | null;
}

/**
 * Runs the camera and the face model in a hidden window of their own.
 *
 * The window exists only while a session uses the camera. It alone is exempt
 * from background throttling, and destroying it releases the camera even if
 * the page has stopped responding.
 */
export class CaptureWindowCamera implements CameraPort {
  private current: Capture | null = null;

  constructor(
    private readonly now: () => number,
    private readonly events: CameraEvents,
    private readonly drawEyes: boolean,
  ) {
    ipcMain.on(channels.captureReady, (event) => {
      const capture = this.owner(event.sender);
      if (!capture) return;
      this.connectPreview();
      event.sender.send(channels.captureStart, capture.options);
      event.sender.send(channels.captureInference, capture.inference);
    });
    ipcMain.on(channels.captureEvent, (event, value: unknown) => {
      const capture = this.owner(event.sender);
      if (!capture || !isAppUrl(event.senderFrame?.url ?? '')) return;
      const message = parseCaptureEvent(value);
      if (message) this.receive(capture, message);
    });
  }

  isCapturePage(contents: WebContents): boolean {
    return this.owner(contents) !== null;
  }

  start(token: number, options: { deviceId: string | null; preview: boolean }): void {
    this.stop();
    const capture: Capture = {
      token,
      window: null,
      options: { ...options, drawEyes: this.drawEyes },
      inference: true,
      clockOffset: Infinity,
      startup: null,
    };
    this.current = capture;
    void this.open(capture);
  }

  setPreview(on: boolean): void {
    if (!this.current) return;
    this.current.options.preview = on;
    this.send(channels.capturePreview, on);
  }

  setInference(on: boolean): void {
    if (!this.current) return;
    this.current.inference = on;
    this.send(channels.captureInference, on);
  }

  stop(): void {
    const capture = this.current;
    this.current = null;
    if (!capture) return;
    if (capture.startup) clearTimeout(capture.startup);
    const { window } = capture;
    if (!window || window.isDestroyed()) return;
    // Ask first, so that tracks stop at once. Then close regardless.
    window.webContents.send(channels.captureStop);
    const destroy = (): void => {
      if (!window.isDestroyed()) window.destroy();
    };
    window.webContents.once('ipc-message', (_event, channel) => {
      if (channel === channels.captureEvent) setImmediate(destroy);
    });
    setTimeout(destroy, 250);
  }

  /** Gives the alignment view a direct line to the capture page. */
  connectPreview(): void {
    const capture = this.current;
    const target = this.events.previewTarget();
    if (!capture?.options.preview || !capture.window || capture.window.isDestroyed() || !target) return;
    const { port1, port2 } = new MessageChannelMain();
    capture.window.webContents.postMessage(channels.previewPort, null, [port1]);
    target.postMessage(channels.previewPort, null, [port2]);
  }

  private async open(capture: Capture): Promise<void> {
    if (!(await this.allowedBySystem())) return this.fail(capture, 'denied');
    if (this.current !== capture) return; // Cancelled while the system asked.

    const window = new BrowserWindow({
      show: false,
      width: 320,
      height: 240,
      skipTaskbar: true,
      webPreferences: {
        preload: join(import.meta.dirname, '../preload/capture.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
    });
    capture.window = window;
    window.webContents.on('render-process-gone', () => this.fail(capture, 'model'));
    window.webContents.on('did-fail-load', () => this.fail(capture, 'model'));
    capture.startup = setTimeout(() => this.fail(capture, 'timeout'), config.capture.startupTimeoutMs);
    window.loadURL(pageUrl('capture.html')).catch(() => this.fail(capture, 'model'));
  }

  private async allowedBySystem(): Promise<boolean> {
    if (process.platform !== 'darwin') return true;
    // Chromium's test camera is not a real device, so macOS has no say in it.
    if (app.commandLine.hasSwitch('use-fake-device-for-media-stream')) return true;
    const status = systemPreferences.getMediaAccessStatus('camera');
    if (status === 'granted') return true;
    if (status === 'denied' || status === 'restricted') return false;
    return systemPreferences.askForMediaAccess('camera');
  }

  private receive(capture: Capture, message: CaptureEvent): void {
    switch (message.type) {
      case 'started':
        if (capture.startup) clearTimeout(capture.startup);
        return this.events.started(capture.token, message.devices);
      case 'failed':
        return this.fail(capture, message.error);
      case 'sample': {
        // Both clocks are monotonic. The smallest offset seen is the one with
        // the least delivery delay, so a busy main process does not turn a
        // burst of late messages into a burst of simultaneous frames.
        const { sample } = message;
        capture.clockOffset = Math.min(capture.clockOffset, this.now() - sample.t);
        const t = sample.t + capture.clockOffset;
        return this.events.sample(capture.token, { ...sample, t }, message.inferenceMs);
      }
      case 'stopped':
        return;
    }
  }

  private fail(capture: Capture, error: CameraError): void {
    if (this.current !== capture) return;
    this.stop();
    this.events.failed(capture.token, error);
  }

  private owner(contents: WebContents): Capture | null {
    const { current } = this;
    if (!current?.window || current.window.isDestroyed()) return null;
    return current.window.webContents.id === contents.id ? current : null;
  }

  private send(channel: string, value: unknown): void {
    const window = this.current?.window;
    if (window && !window.isDestroyed()) window.webContents.send(channel, value);
  }
}
