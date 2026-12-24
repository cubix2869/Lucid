import { ipcRenderer } from 'electron';
import { channels, type LucidBridge } from '../shared/ipc';

export function subscribe<T>(channel: string, listener: (value: T) => void): () => void {
  const handler = (_event: unknown, value: T): void => listener(value);
  ipcRenderer.on(channel, handler);
  return () => void ipcRenderer.removeListener(channel, handler);
}

export const lucidBridge: LucidBridge = {
  send: (command) => ipcRenderer.send(channels.command, command),
  getState: () => ipcRenderer.invoke(channels.getState),
  onState: (listener) => subscribe(channels.state, listener),
  openPromptMenu: (promptId) => ipcRenderer.send(channels.promptMenu, promptId),
};
