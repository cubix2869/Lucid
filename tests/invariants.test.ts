import { expect, it } from 'vitest';
import { closedPose } from '../src/core/simulation';
import type { Command } from '../src/shared/types';
import { Harness } from './harness';

/** A small seeded generator, so that a failure can be repeated. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

it.each(Array.from({ length: 40 }, (_, i) => i + 1))('any order of events keeps the guarantees (seed %i)', (seed) => {
  const next = random(seed);
  const disk = random(seed + 1_000_000);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
  const h = new Harness({ settings: { cameraExplained: next() > 0.5 } });
  const tokens: number[] = [];
  const games: number[] = [];
  const seen = new Set<string>();
  const history: string[] = [];
  let promptId = 0;

  for (let step = 0; step < 400; step++) {
    const { snap } = h;
    tokens.push(h.camera.token);
    if (snap.game) games.push(snap.game.token);
    const prompt = snap.prompt?.id ?? promptId;
    const commands: Command[] = [
      { type: 'start' },
      { type: 'allow-camera' },
      { type: 'timer-only' },
      { type: 'retry-camera' },
      { type: 'cancel-start' },
      { type: 'pause' },
      { type: 'resume' },
      { type: 'end' },
      { type: 'recalibrate' },
      { type: 'set-cues', on: next() > 0.3 },
      { type: 'set-writing', on: next() > 0.7 },
      { type: 'set-muted', on: next() > 0.8 },
      { type: 'set-device', id: pick([null, 'a']) },
      { type: 'test-camera', on: next() > 0.5 },
      { type: 'prompt-play', id: prompt },
      { type: 'prompt-break', id: prompt },
      { type: 'prompt-dismiss', id: prompt },
      { type: 'prompt-false-alarm', id: prompt },
      { type: 'prompt-hold', id: prompt },
      { type: 'set-goal', goal: pick(['', 'Read']) },
      { type: 'set-sensitivity', value: pick(['standard', 'quiet']) },
      { type: 'set-history', on: next() > 0.3 },
      { type: 'close-notice-seen', keep: next() > 0.5 },
      { type: 'game-finished', token: pick([...games, 0]), completed: next() > 0.5 },
      { type: 'answer', productivity: pick([null, 0, 50, 100]) },
      { type: 'edit-answer' },
      { type: 'done' },
    ];
    history.push(snap.phase);
    if (disk() < 0.05) h.diskFull = !h.diskFull;
    const before = { active: snap.activeMs, now: h.now, phase: snap.phase };
    const dice = next();
    // The likely next step for each phase, so that every phase comes up often.
    const onward: Partial<Record<typeof snap.phase, Command>> = {
      idle: { type: 'start' },
      calibrating: { type: 'allow-camera' },
      paused: { type: 'resume' },
      reviewing: { type: 'answer', productivity: 50 },
      complete: { type: 'done' },
      studying: snap.prompt ? { type: 'prompt-play', id: snap.prompt.id } : { type: 'end' },
    };
    const likely = onward[snap.phase];
    if (likely && next() < (likely.type === 'end' ? 0.03 : 0.5)) h.send(likely);
    else if (dice < 0.2) h.send(pick(commands));
    else if (dice < 0.5) h.controller.cameraStarted(pick(tokens), []);
    else if (dice < 0.53) h.controller.cameraFailed(pick(tokens), 'busy');
    else if (dice < 0.56) h.controller.systemPause();
    else if (dice < 0.75) h.run(2_600, closedPose).run(200);
    else {
      h.cameraUp().run(pick([500, 5_000, 70_000]));
    }

    // Only the tracking status depends on time alone, and ticks report it.
    if (h.controller.needsTick) h.controller.tick();
    if (history.some((p) => p !== 'idle')) expect(h.views.shown, `step ${step} after ${history.slice(-3).join(' > ')}`).toEqual(h.views.actual);
    const after = h.snap;
    const { phase } = after;
    const context = `step ${step}, ${history.slice(-5).join(' > ')} > ${phase}`;
    // The camera is closed whenever nothing should be watching.
    const mayWatch = phase === 'calibrating' || phase === 'studying' || phase === 'playing' || after.cameraTest;
    if (!mayWatch) expect(h.camera.open, context).toBe(false);
    if (after.cameraTest) expect(h.camera.open, context).toBe(true);
    if (phase === 'playing' && h.camera.open) expect(h.camera.inference, context).toBe(false);
    if (phase === 'studying' && h.camera.open) expect(h.camera.inference, context).toBe(true);
    // Prompts belong to studying, games to playing.
    if (after.prompt) expect(phase, context).toBe('studying');
    expect(after.game !== null, context).toBe(phase === 'playing');
    expect(after.calibration !== null, context).toBe(phase === 'calibrating');
    expect(after.clockRunning, context).toBe(phase === 'studying');
    // Only studying adds time, and never more than has passed.
    if (before.phase !== 'idle' && phase !== 'idle' && before.phase !== 'complete') {
      expect(after.activeMs - before.active, context).toBeLessThanOrEqual(h.now - before.now + 1e-6);
      if (before.phase === 'paused' && phase === 'paused') expect(after.activeMs).toBe(before.active);
    }
    // A session that belongs in History is there, or in the draft, whatever the disk does.
    const { summary } = after;
    if (summary?.saved && after.settings.historyEnabled) {
      const { id, productivity } = summary.record;
      const kept = summary.failed ? h.draft : h.records.get(id);
      expect(kept, context).toMatchObject({ id, productivity });
    }
    promptId = after.prompt?.id ?? promptId;
    seen.add(phase);
    for (const r of h.records.values()) {
      expect(r.observedMs, context).toBeLessThanOrEqual(r.activeMs + 1e-6);
      expect(r.flaggedMs, context).toBeLessThanOrEqual(r.observedMs + 1e-6);
    }
  }
  expect(seen.size, 'every phase was reached').toBe(7);
});
