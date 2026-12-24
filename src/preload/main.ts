import { contextBridge, ipcRenderer } from 'electron';
import { channels, PREVIEW_MESSAGE, type MainBridge } from '../shared/ipc';
import { lucidBridge, subscribe } from './bridge';

const bridge: MainBridge = {
  ...lucidBridge,
  history: (request) => ipcRenderer.invoke(channels.history, request),
  reportVisibility: (visible) => ipcRenderer.send(channels.visibility, visible),
  openPrivacySettings: () => ipcRenderer.send(channels.openPrivacySettings),
  onOpen: (listener) => {
    const history = subscribe(channels.openHistory, () => listener('history'));
    const settings = subscribe(channels.openSettings, () => listener('settings'));
    return () => {
      history();
      settings();
    };
  },
};
contextBridge.exposeInMainWorld('lucid', bridge);

// A MessagePort cannot cross the context bridge, so it is transferred instead.
ipcRenderer.on(channels.previewPort, (event) => {
  window.postMessage(PREVIEW_MESSAGE, window.location.origin, [event.ports[0]!]);
});
