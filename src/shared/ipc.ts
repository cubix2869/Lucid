import type { FaceSample } from '../core/types';
import type {
  CameraDevice,
  CameraError,
  Command,
  Diagnostics,
  HistoryRequest,
  SessionRecord,
  Snapshot,
} from './types';
import type { ScenarioName } from '../core/simulation';

/** Channel names, in one place so that the preload scripts and main agree. */
export const channels = {
  command: 'lucid:command',
  state: 'lucid:state',
  getState: 'lucid:get-state',
  history: 'lucid:history',
  visibility: 'lucid:visibility',
  promptMenu: 'lucid:prompt-menu',
  openPrivacySettings: 'lucid:open-privacy-settings',
  openHistory: 'lucid:open-history',
  openSettings: 'lucid:open-settings',
  previewPort: 'lucid:preview-port',
  captureReady: 'capture:ready',
  captureStart: 'capture:start',
  capturePreview: 'capture:preview',
  captureInference: 'capture:inference',
  captureStop: 'capture:stop',
  captureEvent: 'capture:event',
  diagnostics: 'dev:diagnostics',
  scenario: 'dev:scenario',
} as const;

/** The message that hands a preview port from a preload script to its page. */
export const PREVIEW_MESSAGE = 'lucid-preview-port';

export interface PreviewFrame {
  width: number;
  height: number;
  pixels: ArrayBuffer;
}

export interface CaptureOptions {
  deviceId: string | null;
  preview: boolean;
  /** Development only: mark the eye landmarks on the preview. */
  drawEyes: boolean;
}

export type CaptureEvent =
  | { type: 'started'; devices: CameraDevice[] }
  | { type: 'failed'; error: CameraError }
  | { type: 'sample'; sample: FaceSample; inferenceMs: number }
  | { type: 'stopped' };

type Unsubscribe = () => void;

/** Exposed to the main window and the panel as window.lucid. */
export interface LucidBridge {
  send(command: Command): void;
  getState(): Promise<Snapshot>;
  onState(listener: (snapshot: Snapshot) => void): Unsubscribe;
  openPromptMenu(promptId: number): void;
}

export interface MainBridge extends LucidBridge {
  history(request: HistoryRequest): Promise<SessionRecord[]>;
  reportVisibility(visible: boolean): void;
  openPrivacySettings(): void;
  /** The application menu asked for a view. */
  onOpen(listener: (view: 'history' | 'settings') => void): Unsubscribe;
}

/** Exposed to the hidden capture page as window.capture. */
export interface CaptureBridge {
  ready(): void;
  onStart(listener: (options: CaptureOptions) => void): void;
  onPreview(listener: (on: boolean) => void): void;
  onInference(listener: (on: boolean) => void): void;
  onStop(listener: () => void): void;
  send(event: CaptureEvent): void;
}

/** Exposed to the development-only diagnostics window as window.dev. */
export interface DevBridge {
  onDiagnostics(listener: (d: Diagnostics) => void): Unsubscribe;
  play(name: ScenarioName): void;
}
