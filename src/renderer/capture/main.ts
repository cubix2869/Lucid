import { FaceLandmarker, type FaceLandmarkerResult } from '@mediapipe/tasks-vision';
import { chooseFace, eyeAspectRatio, faceBox, grainOf, headAngles, LEFT_EYE, RIGHT_EYE, type FaceBox } from '../../core/geometry';
import type { FaceSample } from '../../core/types';
import { config } from '../../shared/config';
import { PREVIEW_MESSAGE, type CaptureOptions, type PreviewFrame } from '../../shared/ipc';
import type { CameraDevice, CameraError } from '../../shared/types';

/**
 * The camera page. It opens the camera, runs the face model, and sends a dozen
 * numbers per frame to the main process. Images and landmarks stay in this
 * process's memory and are overwritten by the next frame.
 *
 * Frames come from the track itself rather than from a <video> element or
 * requestAnimationFrame, so the rate does not depend on any window being
 * visible.
 */

const c = config.capture;
let stream: MediaStream | null = null;
let landmarker: FaceLandmarker | null = null;
let reader: ReadableStreamDefaultReader<VideoFrame> | null = null;
let stopped = false;
let previewOn = false;
let inferenceOn = true;
let drawEyes = false;
let previewPort: MessagePort | null = null;
let lastResult: FaceLandmarkerResult | null = null;

const canvas = (width: number, height: number, willReadFrequently: boolean): OffscreenCanvasRenderingContext2D =>
  new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently, alpha: false })!;
/** The camera's picture as it came. */
const unpackedContext = canvas(c.width, c.height, true);
const frameContext = canvas(c.width, c.height, false);
const previewContext = canvas(c.previewWidth, c.previewHeight, true);
/** The whole picture, small. Then raw pixels at the centre, and of the face. */
const probeContext = canvas(96, 24, true);

class CameraFailure extends Error {
  constructor(readonly reason: CameraError) {
    super(reason);
  }
}

window.addEventListener('message', (event) => {
  if (event.source !== window || event.data !== PREVIEW_MESSAGE) return;
  previewPort?.close();
  previewPort = event.ports[0] ?? null;
});
window.capture.onPreview((on) => (previewOn = on));
window.capture.onInference((on) => (inferenceOn = on));
window.capture.onStop(() => {
  stop();
  window.capture.send({ type: 'stopped' });
});
window.capture.onStart((options) => {
  run(options).catch((error: unknown) => {
    const reason = error instanceof CameraFailure ? error.reason : 'model';
    if (reason === 'model') console.error(error);
    if (!stopped) window.capture.send({ type: 'failed', error: reason });
    stop();
  });
});
window.capture.ready();

function stop(): void {
  stopped = true;
  void reader?.cancel().catch(() => {});
  reader = null;
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  previewPort?.close();
  previewPort = null;
  landmarker?.close();
  landmarker = null;
  lastResult = null;
}

async function run(options: CaptureOptions): Promise<void> {
  previewOn = options.preview;
  drawEyes = options.drawEyes;
  const model = loadModel();
  model.catch(() => {}); // Reported below, after the camera's own result.
  const opened = await openCamera(options.deviceId);
  if (stopped) return opened.getTracks().forEach((track) => track.stop());
  stream = opened;
  const track = opened.getVideoTracks()[0];
  if (!track) throw new CameraFailure('not-found');

  const loaded = await model;
  if (stopped) return loaded.close();
  landmarker = loaded;
  window.capture.send({ type: 'started', devices: await listCameras() });
  navigator.mediaDevices.ondevicechange = async () => {
    if (!stopped) window.capture.send({ type: 'started', devices: await listCameras() });
  };
  await processFrames(track);
  if (!stopped) throw new CameraFailure('disconnected');
}

async function loadModel(): Promise<FaceLandmarker> {
  const base = new URL('mediapipe/', window.location.href).href;
  return FaceLandmarker.createFromOptions(
    {
      wasmLoaderPath: `${base}vision_wasm_internal.js`,
      wasmBinaryPath: `${base}vision_wasm_internal.wasm`,
      crossOriginStorage: false,
    },
    {
      // Ten frames per second is a light load for the CPU, and results do not
      // vary with the graphics driver.
      baseOptions: { modelAssetPath: `${base}face_landmarker.task`, delegate: 'CPU' },
      runningMode: 'VIDEO',
      // The model stays with a face it has found, even if that is somebody behind
      // an empty chair. A second place lets it find the person who comes back.
      numFaces: 2,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    },
  );
}

async function openCamera(deviceId: string | null): Promise<MediaStream> {
  const video: MediaTrackConstraints = {
    width: { ideal: c.width },
    height: { ideal: c.height },
    frameRate: { ideal: 30, max: 30 },
  };
  const open = (extra: MediaTrackConstraints): Promise<MediaStream> =>
    navigator.mediaDevices.getUserMedia({ audio: false, video: { ...video, ...extra } });
  try {
    try {
      return await open(deviceId ? { deviceId: { exact: deviceId } } : {});
    } catch (error) {
      // The chosen camera is unplugged. Use the default one instead.
      const name = error instanceof DOMException ? error.name : '';
      if (deviceId && (name === 'OverconstrainedError' || name === 'NotFoundError')) return await open({});
      throw error;
    }
  } catch (error) {
    const name = error instanceof DOMException ? error.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError') throw new CameraFailure('denied');
    if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new CameraFailure('not-found');
    throw new CameraFailure('busy');
  }
}

async function listCameras(): Promise<CameraDevice[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((d) => d.kind === 'videoinput' && d.deviceId !== '')
    .map((d) => ({ id: d.deviceId, label: d.label || 'Camera' }));
}

/**
 * Thins frames to a target rate on average. Cameras slow down in dim light, and
 * a minimum distance between frames would then drop every second one.
 */
function pacer(fps: number): (now: number) => boolean {
  const interval = 1000 / fps;
  let next = 0;
  return (now) => {
    // The small allowance absorbs jitter in arrival times.
    if (now < next - 8) return false;
    // After a delay the schedule restarts from now, without a burst.
    next = Math.max(next + interval, now);
    return true;
  };
}

let pixels: ImageData | null = null;
let canCopy = true;
/**
 * Copies a frame into one canvas that is used again and again. Chromium keeps a
 * decoded copy of every frame that is drawn directly, up to half a gigabyte, so
 * drawing is only the way out for a camera whose frames cannot be copied.
 */
async function unpack(frame: VideoFrame): Promise<OffscreenCanvas> {
  const { width, height } = frame.visibleRect!;
  if (pixels?.width !== width || pixels.height !== height) {
    pixels = new ImageData(width, height);
    unpackedContext.canvas.width = width;
    unpackedContext.canvas.height = height;
  }
  if (canCopy) {
    try {
      await frame.copyTo(pixels.data, { format: 'RGBA', colorSpace: 'srgb' });
      unpackedContext.putImageData(pixels, 0, 0);
    } catch {
      canCopy = false;
    }
  }
  if (!canCopy) unpackedContext.drawImage(frame, 0, 0, width, height);
  return unpackedContext.canvas;
}

/** Returns when the track ends. Frames that arrive during inference are dropped. */
async function processFrames(track: MediaStreamTrack): Promise<void> {
  const processor = new MediaStreamTrackProcessor({ track, maxBufferSize: 1 });
  reader = processor.readable.getReader();
  const inferenceDue = pacer(c.inferenceFps);
  const previewDue = pacer(c.previewFps);
  while (!stopped && reader) {
    const { value: frame, done } = await reader.read();
    if (done || !frame) return;
    try {
      const now = performance.now();
      const due = inferenceOn && inferenceDue(now);
      const wanted = due || (inferenceOn && isGrainy());
      const preview = previewOn && previewPort !== null && previewDue(now);
      if (!wanted && !preview) continue;
      const picture = await unpack(frame);
      if (stopped) return;
      if (wanted) takeIn(picture, now);
      if (due) analyze(picture, now);
      if (preview) sendPreview(picture);
    } finally {
      frame.close();
    }
  }
}

/** Smoothed brightness of the face, or of the picture without one, uncorrected. */
let light: number | null = null;
/** Smoothed sensor grain of the face, as a share of its brightness. */
let grain: number | null = null;
let takenAt = -Infinity;
/** Where the last face was, as fractions of the picture. */
let face: { left: number; right: number; top: number; bottom: number } | null = null;

/** The face that was measured, and its place among the ones that were found. */
let lastBox: FaceBox | null = null;
let chosen = -1;

const isDim = (): boolean => light !== null && light < c.dim.below;
const isGrainy = (): boolean => isDim() && grain !== null && grain >= c.dim.minGrain;

/** Draws a frame for the model. In dim, grainy light, several frames share one picture. */
function takeIn(picture: OffscreenCanvas, now: number): void {
  // Keep the camera's own proportions, so that pixel distances stay true.
  const width = c.width;
  const height = Math.round((width * picture.height) / picture.width);
  const target = frameContext.canvas;
  if (target.height !== height) target.height = height;
  const { below, maxGain, blendMs } = c.dim;
  const gain = isDim() ? Math.min(maxGain, below / light!) : 1;
  frameContext.globalAlpha = isGrainy() ? 1 - Math.exp((takenAt - now) / blendMs) : 1;
  frameContext.filter = gain > 1 ? `brightness(${gain.toFixed(2)})` : 'none';
  takenAt = now;
  frameContext.drawImage(picture, 0, 0, width, height);
}

function analyze(picture: OffscreenCanvas, t: number): void {
  const target = frameContext.canvas;
  const { width, height } = target;

  const empty: FaceSample = {
    t,
    quality: 'no-face',
    dim: isGrainy(),
    earLeft: NaN,
    earRight: NaN,
    blinkLeft: NaN,
    blinkRight: NaN,
    lookDown: NaN,
    pitch: NaN,
    yaw: NaN,
    faceHeight: NaN,
    centerX: NaN,
    centerY: NaN,
  };
  const usable = probe(picture, t);
  const started = performance.now();
  const result = landmarker!.detectForVideo(target, t);
  const inferenceMs = performance.now() - started;
  lastResult = drawEyes ? result : null;

  const boxes = result.faceLandmarks.map((landmarks) => faceBox(landmarks, width, height));
  chosen = chooseFace(boxes, lastBox);
  const placed = boxes[chosen] ?? null;
  lastBox = placed;
  const points = result.faceLandmarks[chosen];
  const matrix = result.facialTransformationMatrixes[chosen];
  const shapes = result.faceBlendshapes[chosen]?.categories;
  face = placed
    ? {
        left: (placed.centerX - 0.35 * placed.faceHeight) / width,
        right: (placed.centerX + 0.35 * placed.faceHeight) / width,
        top: (placed.centerY - 0.45 * placed.faceHeight) / height,
        bottom: (placed.centerY + 0.45 * placed.faceHeight) / height,
      }
    : null;
  let sample = empty;
  if (usable !== 'ok') {
    sample = { ...empty, quality: usable };
  } else if (points && matrix && shapes) {
    const earLeft = eyeAspectRatio(points, LEFT_EYE, width, height);
    const earRight = eyeAspectRatio(points, RIGHT_EYE, width, height);
    const angles = headAngles(matrix.data);
    const shape = (name: string): number => shapes.find((s) => s.categoryName === name)?.score ?? 0;
    if (earLeft !== null && earRight !== null && placed && angles) {
      sample = {
        t,
        quality: 'ok',
        dim: empty.dim,
        earLeft,
        earRight,
        blinkLeft: shape('eyeBlinkLeft'),
        blinkRight: shape('eyeBlinkRight'),
        lookDown: (shape('eyeLookDownLeft') + shape('eyeLookDownRight')) / 2,
        ...angles,
        ...placed,
      };
    }
  }
  window.capture.send({ type: 'sample', sample, inferenceMs });
}

let previousProbe: Uint8ClampedArray | null = null;
let sameSince: number | null = null;

/** Measures the light, and finds unusable light and feeds that repeat one image. */
function probe(picture: OffscreenCanvas, t: number): 'ok' | 'poor-light' | 'frozen' {
  const { width: w, height: h } = picture;
  probeContext.drawImage(picture, 0, 0, 32, 24);
  probeContext.drawImage(picture, w / 2 - 16, h / 2 - 12, 32, 24, 32, 0, 32, 24);
  const area = face ?? { left: 0, right: 1, top: 0, bottom: 1 };
  const { data } = probeContext.getImageData(0, 0, 64, 24);

  // A live sensor always has some noise, so exact equality means no new image.
  const same = previousProbe !== null && data.every((value, i) => value === previousProbe![i]);
  previousProbe = data;
  if (!same) sameSince = null;
  else sameSince ??= t;
  if (sameSince !== null && t - sameSince >= c.frozenAfterMs) return 'frozen';

  let sum = 0;
  let count = 0;
  for (let y = 0; y < 24; y++) {
    if (y + 0.5 < area.top * 24 || y + 0.5 > area.bottom * 24) continue;
    for (let x = 0; x < 32; x++) {
      if (x + 0.5 < area.left * 32 || x + 0.5 > area.right * 32) continue;
      const i = (y * 64 + x) * 4;
      sum += 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!;
      count++;
    }
  }
  if (count === 0) return 'ok';
  const brightness = sum / count;
  light = (light ?? brightness) + 0.1 * (brightness - (light ?? brightness));
  // At the model's scale, and in whole pixels, since blending between two would hide grain.
  const scale = w / c.width;
  const x = Math.round(((area.left + area.right) / 2) * w - 16 * scale);
  const y = Math.round(((area.top + area.bottom) / 2) * h - 12 * scale);
  probeContext.drawImage(picture, x, y, 32 * scale, 24 * scale, 64, 0, 32, 24);
  const measured = grainOf(probeContext.getImageData(64, 0, 32, 24).data, 32, 24);
  grain = (grain ?? measured) + 0.1 * (measured - (grain ?? measured));
  return brightness < c.minBrightness || brightness > c.maxBrightness ? 'poor-light' : 'ok';
}

function sendPreview(picture: OffscreenCanvas): void {
  // Fill the 4:3 preview, cropping the sides of wider pictures.
  const { width: w, height: h } = picture;
  const scale = Math.max(c.previewWidth / w, c.previewHeight / h);
  const left = (c.previewWidth - w * scale) / 2;
  const top = (c.previewHeight - h * scale) / 2;
  previewContext.drawImage(picture, left, top, w * scale, h * scale);
  const points = lastResult?.faceLandmarks[chosen];
  if (drawEyes && points) {
    previewContext.fillStyle = '#BEE7E8';
    for (const i of [...LEFT_EYE, ...RIGHT_EYE]) {
      const p = points[i]!;
      previewContext.fillRect(left + p.x * w * scale - 1, top + p.y * h * scale - 1, 2, 2);
    }
  }
  const { data } = previewContext.getImageData(0, 0, c.previewWidth, c.previewHeight);
  const message: PreviewFrame = { width: c.previewWidth, height: c.previewHeight, pixels: data.buffer as ArrayBuffer };
  previewPort?.postMessage(message, [message.pixels]);
}
