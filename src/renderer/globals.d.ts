import type { CaptureBridge, DevBridge, MainBridge } from '../shared/ipc';

declare global {
  interface Window {
    /** The panel receives only the LucidBridge part of this. */
    lucid: MainBridge;
    capture: CaptureBridge;
    dev: DevBridge;
  }

  /** Chromium's frame reader for camera tracks. Not yet in TypeScript's DOM library. */
  class MediaStreamTrackProcessor {
    constructor(init: { track: MediaStreamTrack; maxBufferSize?: number });
    readonly readable: ReadableStream<VideoFrame>;
  }
}
