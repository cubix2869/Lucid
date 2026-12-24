import { useEffect, useRef, useState } from 'react';
import { PREVIEW_MESSAGE, type PreviewFrame } from '../../shared/ipc';

let port: MessagePort | null = null;
let show: ((frame: PreviewFrame) => void) | null = null;

// The port can arrive before the component does, so listen from the start.
window.addEventListener('message', (event) => {
  if (event.source !== window || event.data !== PREVIEW_MESSAGE) return;
  port?.close();
  port = event.ports[0] ?? null;
  if (port) port.onmessage = (message: MessageEvent<PreviewFrame>) => show?.(message.data);
});

/** A private mirror. Frames are painted and dropped. */
export function Preview({ className }: { className: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);
  useEffect(() => {
    show = ({ width, height, pixels }) => {
      const target = canvas.current;
      if (!target) return;
      if (target.width !== width) target.width = width;
      if (target.height !== height) target.height = height;
      target.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
      setLive(true);
    };
    return () => {
      show = null;
    };
  }, []);
  return <canvas ref={canvas} className={className} data-live={live} aria-label="Camera preview" role="img" />;
}
