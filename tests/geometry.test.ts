import { FaceLandmarker } from '@mediapipe/tasks-vision';
import { describe, expect, it } from 'vitest';
import { eyeAspectRatio, headAngles, LEFT_EYE, RIGHT_EYE, type Point } from '../src/core/geometry';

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
});
