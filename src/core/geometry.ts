/** Pure geometry on face landmarks. */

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

/** Forehead-to-chin height and the centre of that line, in pixels. */
export function faceBox(
  points: readonly Point[],
  width: number,
  height: number,
): { faceHeight: number; centerX: number; centerY: number } | null {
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
