import { contextBridge, ipcRenderer } from 'electron';
import { channels, PREVIEW_MESSAGE, type CaptureBridge } from '../shared/ipc';
import { subscribe } from './bridge';

const bridge: CaptureBridge = {
  ready: () => ipcRenderer.send(channels.captureReady),
  onStart: (listener) => void subscribe(channels.captureStart, listener),
  onPreview: (listener) => void subscribe(channels.capturePreview, listener),
  onInference: (listener) => void subscribe(channels.captureInference, listener),
  onStop: (listener) => void subscribe<void>(channels.captureStop, () => listener()),
  send: (event) => ipcRenderer.send(channels.captureEvent, event),
};
contextBridge.exposeInMainWorld('capture', bridge);

ipcRenderer.on(channels.previewPort, (event) => {
  window.postMessage(PREVIEW_MESSAGE, window.location.origin, [event.ports[0]!]);
});
