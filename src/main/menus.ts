import { Menu, nativeImage, Tray, type MenuItemConstructorOptions } from 'electron';
import { join } from 'node:path';
import { formatClock } from '../core/format';
import type { CameraStatus, Command, Snapshot } from '../shared/types';

export const cameraLabels: Record<CameraStatus, string> = {
  off: 'Camera off',
  starting: 'Camera starting',
  failed: 'Camera unavailable',
  settling: 'Watching for long blinks',
  watching: 'Watching for long blinks',
  unclear: 'View unclear',
  'view-changed': 'View changed',
};

export interface MenuActions {
  send(command: Command): void;
  showLucid(): void;
  openView(view: 'history' | 'settings'): void;
  quit(): void;
}

function sessionItems(s: Snapshot, actions: MenuActions): MenuItemConstructorOptions[] {
  const active = s.phase === 'studying' || s.phase === 'paused' || s.phase === 'playing' || s.phase === 'calibrating';
  return [
    s.phase === 'paused'
      ? { label: 'Resume', click: () => actions.send({ type: 'resume' }) }
      : { label: 'Pause', enabled: active, click: () => actions.send({ type: 'pause' }) },
    { label: 'End Session', enabled: active, click: () => actions.send({ type: 'end' }) },
    { type: 'separator' },
    {
      label: 'Writing on Paper',
      type: 'checkbox',
      checked: s.writing,
      click: (item) => actions.send({ type: 'set-writing', on: item.checked }),
    },
    {
      label: 'Camera Cues',
      type: 'checkbox',
      checked: active ? s.camera.status !== 'off' && s.camera.status !== 'failed' : s.settings.cameraCues,
      enabled: s.phase !== 'paused' && s.phase !== 'playing',
      click: (item) => actions.send({ type: 'set-cues', on: item.checked }),
    },
    {
      label: 'Mute Until Session Ends',
      type: 'checkbox',
      checked: s.muted,
      enabled: active,
      click: (item) => actions.send({ type: 'set-muted', on: item.checked }),
    },
  ];
}

export function applicationMenu(s: Snapshot, actions: MenuActions, extra: MenuItemConstructorOptions[]): Menu {
  const mac = process.platform === 'darwin';
  return Menu.buildFromTemplate([
    {
      label: 'Lucid',
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: () => actions.openView('settings') },
        { type: 'separator' },
        ...(mac
          ? ([{ role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }] as const)
          : []),
        { label: 'Quit Lucid', accelerator: 'CmdOrCtrl+Q', click: () => actions.quit() },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'Session',
      submenu: [
        { label: 'Start Session', enabled: s.phase === 'idle', click: () => actions.send({ type: 'start' }) },
        ...sessionItems(s, actions),
        { type: 'separator' },
        { label: 'Recalibrate', enabled: s.phase === 'studying', click: () => actions.send({ type: 'recalibrate' }) },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { label: 'Lucid', accelerator: 'CmdOrCtrl+0', click: () => actions.showLucid() },
        { label: 'History', accelerator: 'CmdOrCtrl+Y', click: () => actions.openView('history') },
        { type: 'separator' },
        { role: 'minimize' },
        { role: 'close' },
        ...(mac ? ([{ type: 'separator' }, { role: 'front' }] as const) : []),
      ],
    },
    ...extra,
  ]);
}

/** The prompt's small options menu. It is native, so it can leave the panel. */
export function promptMenu(send: (command: Command) => void, promptId: number, writing: boolean): Menu {
  return Menu.buildFromTemplate([
    { label: 'False alarm', click: () => send({ type: 'prompt-false-alarm', id: promptId }) },
    {
      label: 'Writing on paper',
      type: 'checkbox',
      checked: writing,
      click: () => {
        send({ type: 'set-writing', on: !writing });
        send({ type: 'prompt-dismiss', id: promptId });
      },
    },
    { label: 'Mute for this session', click: () => send({ type: 'set-muted', on: true }) },
  ]);
}

/** Menu bar item, present for the whole of a session. */
export class SessionTray {
  private tray: Tray | null = null;
  private signature = '';
  private title = '';

  constructor(private readonly actions: MenuActions) {}

  update(s: Snapshot, inSession: boolean): void {
    if (!inSession) {
      this.tray?.destroy();
      this.tray = null;
      this.signature = '';
      this.title = '';
      return;
    }
    if (!this.tray) {
      const icon = nativeImage.createFromPath(join(import.meta.dirname, '../../assets/tray/lucidTemplate.png'));
      icon.setTemplateImage(true);
      this.tray = new Tray(icon);
      this.tray.setToolTip('Lucid');
    }
    const time = formatClock(s.activeMs);
    const title = s.phase === 'paused' ? `${time} paused` : time;
    if (title !== this.title) this.tray.setTitle(title, { fontType: 'monospacedDigit' });
    this.title = title;

    // Rebuilding would close an open menu, so do it only when an item changes.
    const signature = JSON.stringify([s.phase, s.camera.status, s.writing, s.muted]);
    if (signature === this.signature) return;
    this.signature = signature;
    const state = { studying: 'Studying', paused: 'Paused', playing: 'Orbit', calibrating: 'Calibrating' };
    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: state[s.phase as keyof typeof state] ?? 'Lucid', enabled: false },
        { label: s.simulation ? 'Simulated camera' : cameraLabels[s.camera.status], enabled: false },
        { type: 'separator' },
        { label: 'Show Lucid', click: () => this.actions.showLucid() },
        ...sessionItems(s, this.actions),
        { type: 'separator' },
        { label: 'Quit Lucid', click: () => this.actions.quit() },
      ]),
    );
  }

  destroy(): void {
    this.tray?.destroy();
    this.tray = null;
  }
}
