import { contextBridge, ipcRenderer } from 'electron';
import { channels, type DevBridge } from '../shared/ipc';
import { subscribe } from './bridge';

const bridge: DevBridge = {
  onDiagnostics: (listener) => subscribe(channels.diagnostics, listener),
  play: (name) => ipcRenderer.send(channels.scenario, name),
};
contextBridge.exposeInMainWorld('dev', bridge);
