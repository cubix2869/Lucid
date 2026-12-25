import { FaceLandmarker } from '@mediapipe/tasks-vision';
import { describe, expect, it } from 'vitest';
import { chooseFace, eyeAspectRatio, faceBox, grainOf, headAngles, LEFT_EYE, RIGHT_EYE, type Point } from '../src/core/geometry';
import { config } from '../src/shared/config';

const face = (points: Record<number, Point>): Point[] => {
  const all: Point[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  for (const [i, p] of Object.entries(points)) all[Number(i)] = p;
  return all;
};

describe('eye aspect ratio', () => {
  // Corners 40 px apart and lids 12 px apart at 640 x 480.
  const px = (x: number, y: number): Point => ({ x: x / 640, y: y / 480 });
  const eye = face({
    33: px(100, 100),
    160: px(113, 94),
    158: px(127, 94),
    133: px(140, 100),
    153: px(127, 106),
    144: px(113, 106),
  });

  it('is measured in pixels, not normalized units', () => {
    expect(eyeAspectRatio(eye, RIGHT_EYE, 640, 480)).toBeCloseTo(12 / 40, 6);
  });

  it('rejects tiny, missing or invalid eyes', () => {
    expect(eyeAspectRatio(face({}), RIGHT_EYE, 640, 480)).toBeNull();
    expect(eyeAspectRatio([], RIGHT_EYE, 640, 480)).toBeNull();
    expect(eyeAspectRatio(face({ 33: { x: NaN, y: 0 } }), RIGHT_EYE, 640, 480)).toBeNull();
  });

  it('uses indices from the eye contours of the installed package', () => {
    const contour = (list: { start: number; end: number }[]) => new Set(list.flatMap((c) => [c.start, c.end]));
    const right = contour(FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE);
    const left = contour(FaceLandmarker.FACE_LANDMARKS_LEFT_EYE);
    expect(RIGHT_EYE.every((i) => right.has(i))).toBe(true);
    expect(LEFT_EYE.every((i) => left.has(i))).toBe(true);
  });
});

describe('head angles', () => {
  const pitchMatrix = (degrees: number): number[] => {
    const a = (degrees * Math.PI) / 180;
    return [1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, -40, 1];
  };
  it('reads chin-down rotation as positive pitch', () => {
    expect(headAngles(pitchMatrix(20))!.pitch).toBeCloseTo(20, 5);
    expect(headAngles(pitchMatrix(-12))!.pitch).toBeCloseTo(-12, 5);
    expect(headAngles([1, 2])).toBeNull();
  });
  it('reads a turn as yaw, and nothing from a broken matrix', () => {
    const a = (25 * Math.PI) / 180;
    const turned = [Math.cos(a), 0, -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, 0, 0, -40, 1];
    expect(headAngles(turned)).toEqual({ pitch: 0, yaw: expect.closeTo(25, 5) });
    expect(headAngles(turned.map((v, i) => (i === 2 ? NaN : v)))).toBeNull();
  });
});

describe('the face box', () => {
  it('is measured from forehead to chin in pixels', () => {
    const points = face({ 10: { x: 0.4, y: 0.25 }, 152: { x: 0.5, y: 0.75 } });
    expect(faceBox(points, 640, 480)).toEqual({ faceHeight: Math.hypot(64, 240), centerX: 288, centerY: 240 });
  });
  it('is missing without usable points', () => {
    expect(faceBox([], 640, 480)).toBeNull();
    expect(faceBox(face({}), 640, 480)).toBeNull();
    expect(faceBox(face({ 10: { x: NaN, y: 0.2 } }), 640, 480)).toBeNull();
  });
});

describe('sensor grain', () => {
  const [width, height] = [32, 24];
  const patch = (level: (x: number, y: number) => number): Uint8ClampedArray =>
    Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => {
      const pixel = Math.floor(i / 4);
      return level(pixel % width, Math.floor(pixel / width));
    });
  /** Repeatable noise, close to a normal distribution. */
  let seed = 1;
  const noise = (): number => {
    let sum = -6;
    for (let i = 0; i < 12; i++) sum += (seed = (seed * 16807) % 2147483647) / 2147483647;
    return sum;
  };

  it('measures noise as a share of the brightness', () => {
    // Every channel of a pixel gets its own noise, as on a sensor.
    expect(grainOf(patch(() => 100 + 10 * noise()), width, height)).toBeCloseTo(0.075, 2);
    expect(grainOf(patch(() => 40 + 8 * noise()), width, height)).toBeGreaterThan(config.capture.dim.minGrain);
  });

  it('ignores slopes and stripes, but not a chequered pattern', () => {
    expect(grainOf(patch((x, y) => 20 + 3 * x + 2 * y), width, height)).toBeCloseTo(0, 6);
    const rows = patch((_, y) => (y % 2 === 0 ? 60 : 80));
    const columns = patch((x) => (x % 2 === 0 ? 60 : 80));
    expect(grainOf(rows, width, height)).toBeCloseTo(0, 6);
    expect(grainOf(columns, width, height)).toBeCloseTo(0, 6);
    const checks = patch((x, y) => ((x + y) % 2 === 0 ? 60 : 80));
    // Each pixel differs from its sides by 20, so the filter gives 8 * 20 / 6.
    expect(grainOf(checks, width, height)).toBeCloseTo((1.48 * 160) / 6 / 70, 4);
  });

  it('does not take a dark but clear face for a grainy one', () => {
    const shaded = patch((x, y) => 60 + x + y / 2 + noise() / 2);
    expect(grainOf(shaded, width, height)).toBeLessThan(0.02);
    const edge = patch((x) => (x < 12 ? 30 : 90));
    expect(grainOf(edge, width, height)).toBe(0);
    expect(grainOf(patch(() => 0), width, height)).toBe(0);
  });
});

describe('choosing a face', () => {
  const box = (faceHeight: number, centerX: number) => ({ faceHeight, centerX, centerY: 240 });
  it('takes the nearest person at first', () => {
    expect(chooseFace([box(90, 560), box(240, 230)], null)).toBe(1);
    expect(chooseFace([], null)).toBe(-1);
    expect(chooseFace([null], box(240, 230))).toBe(-1);
  });

  it('stays with the same person beside somebody of a similar size', () => {
    expect(chooseFace([box(200, 480), box(180, 200)], box(182, 205))).toBe(1);
  });

  it('leaves the person behind once somebody sits down in front', () => {
    expect(chooseFace([box(90, 560), box(240, 230)], box(90, 562))).toBe(1);
    expect(chooseFace([box(90, 560)], box(240, 230))).toBe(0);
  });
});
