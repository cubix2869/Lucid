/** Pure geometry on face landmarks. */

import { config } from '../shared/config';
import { median } from './stats';

export interface Point {
  x: number;
  y: number;
}

/**
 * Eye contour indices in the order p1 to p6: outer or inner corner, two upper
 * lid points, the opposite corner, two lower lid points. They were checked
 * against the contours published in the installed @mediapipe/tasks-vision.
 * "Right" and "left" are the subject's own.
 */
export const RIGHT_EYE = [33, 160, 158, 133, 153, 144] as const;
export const LEFT_EYE = [362, 385, 387, 263, 373, 380] as const;
const FOREHEAD = 10;
const CHIN = 152;

const distance = (a: Point, b: Point, w: number, h: number): number =>
  Math.hypot((a.x - b.x) * w, (a.y - b.y) * h);

/**
 * EAR = (|p2 p6| + |p3 p5|) / (2 |p1 p4|), measured in real pixels because
 * normalized coordinates are stretched by the image's aspect ratio.
 * Returns null when the eye is too small or the numbers are unusable.
 */
export function eyeAspectRatio(
  points: readonly Point[],
  eye: readonly number[],
  width: number,
  height: number,
): number | null {
  const p = eye.map((i) => points[i]);
  if (p.length !== 6 || p.some((q) => !q || !Number.isFinite(q.x) || !Number.isFinite(q.y))) return null;
  const [p1, p2, p3, p4, p5, p6] = p as [Point, Point, Point, Point, Point, Point];
  const across = distance(p1, p4, width, height);
  if (!(across > 4)) return null;
  const ear = (distance(p2, p6, width, height) + distance(p3, p5, width, height)) / (2 * across);
  return Number.isFinite(ear) ? ear : null;
}

/**
 * Sensor grain in a small patch of RGBA pixels, as a share of its brightness.
 * The filter ignores flat areas and even slopes, and the median ignores edges.
 */
export function grainOf(rgba: Uint8ClampedArray, width: number, height: number): number {
  const at = (x: number, y: number): number => {
    const i = (y * width + x) * 4;
    return 0.2126 * rgba[i]! + 0.7152 * rgba[i + 1]! + 0.0722 * rgba[i + 2]!;
  };
  const residuals: number[] = [];
  let sum = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const corners = at(x - 1, y - 1) + at(x + 1, y - 1) + at(x - 1, y + 1) + at(x + 1, y + 1);
      const sides = at(x, y - 1) + at(x - 1, y) + at(x + 1, y) + at(x, y + 1);
      residuals.push(Math.abs(corners - 2 * sides + 4 * at(x, y)) / 6);
      sum += at(x, y);
    }
  }
  // 1.48 turns the median deviation of normal noise into its standard deviation.
  return (1.48 * median(residuals)) / Math.max(1, sum / residuals.length);
}

export interface FaceBox {
  faceHeight: number;
  centerX: number;
  centerY: number;
}

/**
 * Which face belongs to the person at the desk, or -1 without any. It stays with
 * the last one, but not when somebody clearly nearer to the camera is there, as
 * when they return and only a person behind them was left in view.
 */
export function chooseFace(faces: readonly (FaceBox | null)[], last: FaceBox | null): number {
  const heights = faces.map((f) => f?.faceHeight ?? 0);
  const largest = Math.max(0, ...heights);
  if (largest === 0) return -1;
  if (last) {
    const distances = faces.map((f) =>
      f ? Math.hypot(f.centerX - last.centerX, f.centerY - last.centerY) / last.faceHeight : Infinity,
    );
    const nearest = distances.indexOf(Math.min(...distances));
    const { jumpFaceHeights, clearlyNearer } = config.quality;
    if (distances[nearest]! <= jumpFaceHeights && largest < clearlyNearer * heights[nearest]!) return nearest;
  }
  return heights.indexOf(largest);
}

/** Forehead-to-chin height and the centre of that line, in pixels. */
export function faceBox(
  points: readonly Point[],
  width: number,
  height: number,
): FaceBox | null {
  const top = points[FOREHEAD];
  const chin = points[CHIN];
  if (!top || !chin) return null;
  const faceHeight = distance(top, chin, width, height);
  if (!Number.isFinite(faceHeight) || faceHeight <= 0) return null;
  return {
    faceHeight,
    centerX: ((top.x + chin.x) / 2) * width,
    centerY: ((top.y + chin.y) / 2) * height,
  };
}

/**
 * Head angles from MediaPipe's column-major 4x4 facial transformation matrix.
 * Verified by rendering a head at known angles through the bundled model:
 * positive pitch is chin down.
 */
export function headAngles(m: ArrayLike<number>): { pitch: number; yaw: number } | null {
  if (m.length < 16) return null;
  const deg = 180 / Math.PI;
  const pitch = Math.atan2(m[6]!, m[10]!) * deg;
  const yaw = Math.atan2(-m[2]!, Math.hypot(m[0]!, m[1]!)) * deg;
  return Number.isFinite(pitch) && Number.isFinite(yaw) ? { pitch, yaw } : null;
}
