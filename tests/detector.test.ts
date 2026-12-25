import { describe, expect, it } from 'vitest';
import { DrowsinessDetector } from '../src/core/detector';
import {
  closedPose,
  poseToSample,
  restingPose,
  simulatedBaseline,
  type Pose,
} from '../src/core/simulation';
import type { Cue } from '../src/core/types';

/** Feeds poses at a steady frame rate and collects the cues. */
class Rig {
  t = 0;
  cues: Cue[] = [];
  detector = new DrowsinessDetector(simulatedBaseline);
  constructor(readonly frameMs = 100) {
    this.hold(5_000);
  }
  hold(ms: number, pose: Partial<Pose> = {}): this {
    const end = this.t + ms;
    for (; this.t < end; this.t += this.frameMs) {
      const sample = poseToSample(this.t, { ...restingPose, ...pose });
      this.cues.push(...this.detector.step(sample).cues);
    }
    return this;
  }
  /** Time passes without any frames. */
  silence(ms: number): this {
    this.t += ms;
    return this;
  }
  standard(): Cue[] {
    return this.cues.filter((c) => c.level === 'standard');
  }
  quiet(): Cue[] {
    return this.cues.filter((c) => c.level === 'quiet');
  }
}

describe('ordinary behaviour stays silent', () => {
  it('ignores normal blinks', () => {
    const rig = new Rig();
    for (let i = 0; i < 40; i++) rig.hold(2_500).hold(200, closedPose);
    expect(rig.cues).toEqual([]);
    expect(rig.detector.episodes).toEqual([]);
  });

  it('counts each blink once, however long', () => {
    const record = { episodes: [], observed: [], blinks: 0, litMs: 0 };
    const rig = new Rig();
    rig.detector = new DrowsinessDetector(simulatedBaseline, record);
    rig.hold(1_000).hold(100, closedPose).hold(1_000).hold(200, closedPose).hold(1_000).hold(900, closedPose).hold(1_000);
    expect(record.blinks).toBe(3);
  });

  it('ignores a long wink with either eye', () => {
    const rig = new Rig().hold(4_000, { left: 0.15, blink: 0.4 }).hold(2_000).hold(4_000, { right: 0.15, blink: 0.4 });
    expect(rig.cues).toEqual([]);
  });

  it('ignores a stretch, which turns and moves the head', () => {
    const rig = new Rig().hold(1_500, { yaw: 24, drop: -0.2, pitchDown: -20 }).hold(800, { quality: 'no-face' }).hold(3_000);
    expect(rig.cues).toEqual([]);
  });

  it('ignores a glance down, short or long', () => {
    const lowered = { left: 0.42, right: 0.4, blink: 0.4 };
    const rig = new Rig().hold(1_000, lowered).hold(3_000).hold(10_000, lowered).hold(3_000);
    expect(rig.cues).toEqual([]);
  });

  it('ignores a glance down that begins with a blink, or has blinks in it', () => {
    const lowered = { left: 0.42, right: 0.4, blink: 0.4 };
    const rig = new Rig();
    for (let i = 0; i < 4; i++) rig.hold(250, closedPose).hold(4_000, lowered);
    rig.hold(3_000);
    expect(rig.cues).toEqual([]);
    expect(rig.detector.episodes).toEqual([]);
  });

  it('still notices eyes that shut during a glance down', () => {
    const lowered = { left: 0.42, right: 0.4, blink: 0.4 };
    const rig = new Rig().hold(1_000, lowered).hold(2_300, closedPose).hold(3_000);
    expect(rig.standard()).toHaveLength(1);
  });

  it('recognizes shut eyes at a tilted angle from the two signals together', () => {
    const shut = { left: 0.17, right: 0.2, blink: 0.65, pitchDown: 14 };
    const rig = new Rig().hold(4_000, { pitchDown: 14 }).hold(2_300, shut).hold(3_000);
    expect(rig.standard()).toHaveLength(1);
  });

  it('needs clearer signs of shut eyes when the head is tilted down', () => {
    const faint = { left: 0.2, right: 0.22, blink: 0.6 };
    expect(new Rig().hold(2_300, faint).hold(3_000).standard()).toHaveLength(1);
    const tilted = new Rig().hold(4_000, { pitchDown: 12 }).hold(2_300, { ...faint, pitchDown: 12 }).hold(3_000);
    expect(tilted.cues).toEqual([]);
  });

  describe('when a look down scores as high as shut eyes, as it does for some people', () => {
    const low = { left: 0.18, right: 0.2, blink: 0.67, lookDown: 0.75 };

    it('is told by the head, which moves together with the lids', () => {
      const down = { ...low, pitchDown: 14 };
      const rig = new Rig().hold(200, { ...low, pitchDown: 4 }).hold(6_000, down);
      // A blink on the way, and then the eyes stay on the page.
      rig.hold(300, { pitchDown: 14 }).hold(6_000, down).hold(3_000);
      const aside = new Rig().hold(200, { ...low, yaw: 8 }).hold(4_000, { ...low, yaw: 18 }).hold(3_000);
      for (const { cues, detector } of [rig, aside]) {
        expect(cues).toEqual([]);
        expect(detector.episodes).toEqual([]);
      }
    });

    it('still notices the same eyes when the head stays, or sinks later', () => {
      expect(new Rig().hold(2_300, low).hold(3_000).standard()).toHaveLength(1);
      expect(new Rig().hold(1_000, low).hold(1_300, { ...low, pitchDown: 14 }).hold(3_000).standard()).toHaveLength(1);
    });

    it('starts afresh once the eyes are open in the new position', () => {
      const rig = new Rig().hold(1_000, { ...low, pitchDown: 14 }).hold(4_000, { pitchDown: 14 });
      expect(rig.hold(2_300, { ...low, pitchDown: 14 }).hold(3_000).standard()).toHaveLength(1);
    });

    it('notices clearly shut eyes even if the head moved with them', () => {
      expect(new Rig().hold(2_300, { ...closedPose, left: 0.1, right: 0.1, pitchDown: 14 }).hold(3_000).standard()).toHaveLength(1);
    });
  });

  it('counts lids that are clearly not shut as observed, and unclear ones as unknown', () => {
    const observed = (blink: number): number => {
      const rig = new Rig();
      const before = rig.detector.observed.at(-1)!.end;
      rig.hold(10_000, { left: 0.42, right: 0.4, blink });
      expect(rig.cues).toEqual([]);
      return rig.detector.observed.at(-1)!.end - before;
    };
    expect(observed(0.4)).toBeGreaterThan(9_500);
    expect(observed(0.7)).toBeLessThan(350);
  });
});

describe('long closure', () => {
  it('gives one cue after two seconds of confident closure', () => {
    const rig = new Rig().hold(2_100, closedPose).hold(4_000);
    expect(rig.standard()).toHaveLength(1);
    expect(rig.standard()[0]!.kind).toBe('long-closure');
    expect(rig.detector.episodes).toHaveLength(1);
  });

  it('does not repeat while the eyes stay closed, and records the whole closure', () => {
    const rig = new Rig().hold(20_000, closedPose);
    expect(rig.standard()).toHaveLength(1);
    const [interval] = rig.detector.episodes[0]!.intervals;
    expect(rig.detector.episodes[0]!.intervals).toHaveLength(1);
    expect(interval!.end - interval!.start).toBeGreaterThan(19_000);
  });

  it('stays silent just below the threshold', () => {
    expect(new Rig().hold(1_700, closedPose).hold(4_000).cues).toEqual([]);
  });

  it('sends the quiet cue only after 2.4 seconds', () => {
    expect(new Rig().hold(2_200, closedPose).hold(4_000).quiet()).toHaveLength(0);
    expect(new Rig().hold(2_800, closedPose).hold(4_000).quiet()).toHaveLength(1);
  });

  it('uses hysteresis, so lids between the thresholds do not split a closure', () => {
    const rig = new Rig().hold(900, closedPose).hold(300, { left: 0.6, right: 0.6, blink: 0.97 }).hold(900, closedPose);
    expect(rig.standard()).toHaveLength(1);
  });

  it('bridges a flicker without clear evidence, but only a short one', () => {
    const unclear = { left: 0.6, right: 0.6, blink: 0.5 };
    expect(new Rig().hold(1_000, closedPose).hold(200, unclear).hold(1_000, closedPose).standard()).toHaveLength(1);
    expect(new Rig().hold(1_000, closedPose).hold(700, unclear).hold(1_000, closedPose).standard()).toHaveLength(0);
  });

  it('merges cues until the eyes have been open and steady again', () => {
    const rig = new Rig().hold(2_500, closedPose).hold(1_000).hold(2_500, closedPose).hold(1_000);
    expect(rig.detector.episodes).toHaveLength(1);
    expect(rig.detector.episodes[0]!.intervals).toHaveLength(2);
    rig.hold(5_000).hold(2_500, closedPose).hold(1_000);
    expect(rig.detector.episodes).toHaveLength(2);
    expect(rig.standard()).toHaveLength(2);
  });

  it('behaves the same at 8 and 12 frames per second', () => {
    for (const frameMs of [1000 / 8, 1000 / 12]) {
      expect(new Rig(frameMs).hold(2_200, closedPose).hold(4_000).standard()).toHaveLength(1);
      expect(new Rig(frameMs).hold(1_500, closedPose).hold(4_000).standard()).toHaveLength(0);
    }
  });
});

describe('repeated closures', () => {
  it('gives a cue for three distinct slow closures within 35 seconds', () => {
    const rig = new Rig();
    for (let i = 0; i < 3; i++) rig.hold(900, closedPose).hold(8_000);
    expect(rig.standard().map((c) => c.kind)).toEqual(['repeated-closures']);
    // Only the closure that completed the pattern is flagged.
    expect(rig.detector.episodes[0]!.intervals).toHaveLength(1);
  });

  it('does not count closures spread beyond the window', () => {
    const rig = new Rig();
    for (let i = 0; i < 5; i++) rig.hold(900, closedPose).hold(19_000);
    expect(rig.cues).toEqual([]);
  });

  it('needs reopening between closures', () => {
    const rig = new Rig();
    for (let i = 0; i < 3; i++) rig.hold(500, closedPose).hold(200, { left: 0.6, right: 0.6, blink: 0.5 });
    rig.hold(4_000);
    expect(rig.standard().filter((c) => c.kind === 'repeated-closures')).toEqual([]);
  });

  it('notices a long closure after eyes that only half opened', () => {
    const half = { left: 0.75, right: 0.6, blink: 0.3 };
    const rig = new Rig().hold(300, closedPose).hold(300, half).hold(2_500, closedPose).hold(3_000);
    expect(rig.standard().map((c) => c.kind)).toEqual(['long-closure']);
  });

  it('counts closures with only half-open eyes between them once', () => {
    const half = { left: 0.75, right: 0.6, blink: 0.3 };
    const rig = new Rig();
    for (let i = 0; i < 6; i++) rig.hold(900, closedPose).hold(300, half);
    rig.hold(4_000);
    expect(rig.cues).toEqual([]);
  });

  it('needs four closures for the quiet cue, without adding an episode', () => {
    const rig = new Rig();
    for (let i = 0; i < 4; i++) rig.hold(900, closedPose).hold(5_000);
    expect(rig.quiet()).toHaveLength(1);
    expect(rig.detector.episodes).toHaveLength(1);
  });
});

describe('head position', () => {
  const dipped = { drop: 0.28, pitchDown: 18 };

  it('is silent for a long dip alone', () => {
    const rig = new Rig().hold(60_000, dipped);
    expect(rig.cues).toEqual([]);
    expect(rig.detector.episodes).toEqual([]);
  });

  it('qualifies when a slow closure supports a sustained dip', () => {
    const rig = new Rig().hold(8_000, dipped).hold(900, { ...closedPose, ...dipped }).hold(8_000, dipped);
    expect(rig.standard().map((c) => c.kind)).toEqual(['head-dip']);
  });

  it('qualifies when the head sinks too far to see the eyes that just shut', () => {
    const sunk = { ...closedPose, drop: 0.4, pitchDown: 35 };
    const rig = new Rig().hold(8_000).hold(1_000, closedPose).hold(13_000, sunk);
    expect(rig.standard().map((c) => c.kind)).toEqual(['head-dip']);
    // The hidden eyes stay unknown, so only what was seen of the closure counts.
    const [{ intervals } = { intervals: [] }] = rig.detector.episodes;
    expect(intervals).toHaveLength(1);
    expect(intervals[0]!.end - intervals[0]!.start).toBeLessThan(1_100);
  });

  it('is silent when the head sinks after a blink, or the face is lost', () => {
    const sunk = { ...closedPose, drop: 0.4, pitchDown: 35 };
    expect(new Rig().hold(8_000).hold(300, closedPose).hold(30_000, sunk).cues).toEqual([]);
    const lost = { ...closedPose, quality: 'no-face' as const };
    expect(new Rig().hold(8_000).hold(1_000, closedPose).hold(4_000, lost).hold(20_000, sunk).cues).toEqual([]);
  });

  it('ignores a slow closure from more than 20 seconds ago', () => {
    const rig = new Rig().hold(900, closedPose).hold(15_000).hold(20_000, dipped);
    expect(rig.cues).toEqual([]);
  });

  it('needs both the drop and the tilt', () => {
    const lowOnly = { drop: 0.3, pitchDown: 4 };
    const rig = new Rig().hold(8_000, lowOnly).hold(900, { ...closedPose, ...lowOnly }).hold(20_000, lowOnly);
    expect(rig.cues).toEqual([]);
  });

  it('records only the part of the closure that fell within the dip', () => {
    const rig = new Rig().hold(8_000).hold(600, closedPose);
    const dip = rig.t;
    rig.hold(700, { ...closedPose, ...dipped }).hold(12_000, dipped);
    const intervals = rig.detector.episodes.flatMap((e) => e.intervals);
    expect(rig.standard()).toHaveLength(1);
    expect(Math.min(...intervals.map((i) => i.start))).toBeGreaterThanOrEqual(dip);
  });

  it('is ignored while writing on paper', () => {
    const rig = new Rig();
    rig.detector.setWriting(true);
    rig.hold(8_000, dipped).hold(900, { ...closedPose, ...dipped }).hold(20_000, dipped);
    expect(rig.cues).toEqual([]);
  });

  it('still notices a confident closure at a usable angle while writing', () => {
    const rig = new Rig();
    rig.detector.setWriting(true);
    rig.hold(2_300, closedPose).hold(1_000);
    expect(rig.standard()).toHaveLength(1);
  });

  it('treats eyes at a steep angle as unknown', () => {
    const rig = new Rig().hold(10_000, { ...closedPose, pitchDown: 40, drop: 0.5 });
    expect(rig.cues).toEqual([]);
  });
});

describe('unknown data never becomes a closure', () => {
  it.each(['no-face', 'poor-light', 'frozen'] as const)('%s', (quality) => {
    const rig = new Rig().hold(1_000, closedPose).hold(30_000, { ...closedPose, quality }).hold(5_000);
    expect(rig.cues).toEqual([]);
  });

  it('does not bridge a stalled stream', () => {
    const rig = new Rig().hold(1_000, closedPose).silence(1_200).hold(1_000, closedPose).hold(4_000);
    expect(rig.cues).toEqual([]);
  });

  it('bridges a gap of up to 350 ms only', () => {
    expect(new Rig().hold(1_000, closedPose).silence(200).hold(1_000, closedPose).standard()).toHaveLength(1);
    expect(new Rig().hold(1_000, closedPose).silence(400).hold(1_000, closedPose).standard()).toHaveLength(0);
  });

  it('breaks on an abrupt head turn', () => {
    const rig = new Rig().hold(1_000, closedPose).hold(200, { ...closedPose, yaw: 55 }).hold(300, closedPose);
    rig.hold(5_000, { yaw: 55, ...closedPose }).hold(4_000);
    expect(rig.cues).toEqual([]);
  });

  it('needs stable tracking again after a loss', () => {
    const rig = new Rig().hold(5_000, { quality: 'no-face' }).hold(500).hold(2_500, closedPose);
    expect(rig.cues).toEqual([]);
    rig.hold(5_000).hold(2_500, closedPose);
    expect(rig.standard()).toHaveLength(1);
  });

  it('clears older candidates after a sustained loss', () => {
    const rig = new Rig().hold(900, closedPose).hold(3_000).hold(900, closedPose).hold(3_000);
    rig.hold(5_000, { quality: 'no-face' }).hold(4_000).hold(900, closedPose).hold(3_000);
    expect(rig.cues).toEqual([]);
  });

  it('forgets a slow closure from before the loss when the head then dips', () => {
    const rig = new Rig().hold(900, closedPose).hold(1_000).hold(4_000, { quality: 'no-face' });
    rig.hold(14_000, { drop: 0.28, pitchDown: 18 });
    expect(rig.cues).toEqual([]);
  });

  it('starts from the first new frame after a loss, not from older ones', () => {
    const rig = new Rig().hold(500, closedPose).hold(200, { quality: 'no-face' });
    const { reading } = rig.detector.step(poseToSample(rig.t, restingPose));
    expect(reading).toMatchObject({ usable: true, closed: false });
    expect(reading.ratioLeft).toBeCloseTo(1);
    expect(reading.ratioRight).toBeCloseTo(1);
  });

  it('ignores repeated and backwards timestamps', () => {
    const rig = new Rig();
    rig.hold(1_000, closedPose);
    for (let i = 0; i < 50; i++) rig.detector.step(poseToSample(rig.t - 500, { ...restingPose, ...closedPose }));
    expect(rig.detector.episodes).toEqual([]);
  });

  it('does not judge a person in the background when the chair is empty', () => {
    const rig = new Rig();
    const before = rig.detector.observed.at(-1)!.end;
    for (let i = 0; i < 100; i++, rig.t += 100) {
      const behind = poseToSample(rig.t, { ...restingPose, ...(i > 30 && i < 60 ? closedPose : {}) });
      rig.cues.push(...rig.detector.step({ ...behind, faceHeight: 80, centerX: 560 }).cues);
    }
    expect(rig.cues).toEqual([]);
    expect(rig.detector.observed.at(-1)!.end).toBe(before);
    rig.hold(5_000);
    expect(rig.detector.status(rig.t)).toBe('watching');
  });

  it('reports a sustained change of viewpoint instead of adapting to it', () => {
    const rig = new Rig();
    for (let i = 0; i < 300; i++, rig.t += 100) {
      rig.detector.step({ ...poseToSample(rig.t, restingPose), faceHeight: 90 });
      if (i === 150) expect(rig.detector.status(rig.t)).toBe('unclear');
    }
    expect(rig.detector.status(rig.t)).toBe('view-changed');
    rig.hold(5_000);
    expect(rig.detector.status(rig.t)).toBe('watching');
  });
});

describe('reset', () => {
  it('drops pending evidence but keeps the record', () => {
    const rig = new Rig().hold(2_200, closedPose).hold(4_000).hold(900, closedPose).hold(2_000).hold(900, closedPose);
    rig.detector.reset();
    rig.hold(4_000).hold(900, closedPose).hold(3_000);
    expect(rig.detector.episodes).toHaveLength(1);
    expect(rig.standard()).toHaveLength(1);
  });

  it('leaves nothing behind that changes what comes next', () => {
    const dipped = { drop: 0.28, pitchDown: 18 };
    const poses: Partial<Pose>[] = [
      {},
      closedPose,
      { left: 0.75, right: 0.6, blink: 0.3 },
      dipped,
      { ...closedPose, ...dipped },
      { ...closedPose, pitchDown: 10, blink: 0.62 },
      { yaw: 55 },
      { quality: 'no-face' },
    ];
    // Pairs of poses, before the reset and after it.
    const pairs = poses.flatMap((a) => poses.map((b) => [a, b] as const));
    const play = (before: (typeof pairs)[number] | null, after: (typeof pairs)[number]): unknown => {
      const rig = new Rig();
      if (before) rig.hold(1_000, before[0]).hold(1_000, before[1]);
      else rig.t += 2_000;
      rig.detector.reset();
      rig.cues = [];
      const seen: unknown[] = [];
      for (const [ms, pose] of [[400, after[0]], [2_600, after[1]], [13_000, dipped]] as const) {
        for (const end = rig.t + ms; rig.t < end; rig.t += 100) {
          const { reading, cues } = rig.detector.step(poseToSample(rig.t, { ...restingPose, ...pose }));
          seen.push([reading.reason, reading.closed, ...cues.filter((c) => c.level === 'standard').map((c) => c.kind)]);
        }
      }
      return seen;
    };
    // The first pose after it shows what is left behind, so a few second ones are enough.
    for (const after of pairs.filter(([, b]) => b === closedPose || b === dipped)) {
      const expected = play(null, after);
      for (const before of pairs) expect(play(before, after), JSON.stringify([before, after])).toEqual(expected);
    }
  });

  it('does not count eyes that were already closed', () => {
    const rig = new Rig();
    rig.detector.reset();
    rig.hold(10_000, closedPose);
    expect(rig.cues).toEqual([]);
  });
});
