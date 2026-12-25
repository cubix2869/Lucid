import { describe, expect, it } from 'vitest';
import { closedPose, config, Harness, minutes } from './harness';

describe('starting', () => {
  it('explains the camera before the first request, then calibrates and studies', () => {
    const h = new Harness({ settings: { cameraExplained: false } });
    h.send({ type: 'start' });
    expect(h.snap.calibration?.step).toBe('consent');
    expect(h.camera.starts).toBe(0);
    h.send({ type: 'allow-camera' });
    expect(h.camera).toMatchObject({ open: true, preview: true });
    h.cameraUp().run(4_300);
    expect(h.snap.phase).toBe('studying');
    expect(h.camera.preview).toBe(false);
    expect(h.snap.activeMs).toBeLessThan(500); // Calibration is not study time.
  });

  it('starts at once without the camera when cues are off', () => {
    const h = new Harness({ settings: { cameraCues: false } }).send({ type: 'start' }).run(5_000);
    expect(h.snap.activeMs).toBe(5_000);
    expect(h.camera.starts).toBe(0);
  });

  it.each(['denied', 'busy', 'model', 'not-found'] as const)('leaves a usable timer when the camera is %s', (error) => {
    const h = new Harness().send({ type: 'start' });
    h.controller.cameraFailed(h.camera.token, error);
    expect(h.snap.calibration?.step).toBe('failed');
    expect(h.camera.open).toBe(false);
    h.send({ type: 'timer-only' }).run(3_000);
    expect(h.snap).toMatchObject({ phase: 'studying', activeMs: 3_000 });
    expect(h.settings.cameraCues).toBe(true);
  });

  it('ignores a permission answer that arrives after cancelling', () => {
    const h = new Harness().send({ type: 'start' });
    const stale = h.camera.token;
    h.send({ type: 'cancel-start' });
    h.controller.cameraStarted(stale, []);
    h.controller.cameraFailed(stale, 'denied');
    expect(h.snap).toMatchObject({ phase: 'idle', calibration: null, camera: { status: 'off', error: null } });
    expect(h.camera.open).toBe(false);
  });

  it('offers a way out after 12 seconds without a face, and retries', () => {
    const h = new Harness().send({ type: 'start' }).cameraUp().run(12_400, { quality: 'no-face' });
    expect(h.snap.calibration).toMatchObject({ step: 'stalled', progress: 0 });
    h.send({ type: 'retry-camera' }).run(4_300);
    expect(h.snap.phase).toBe('studying');
  });

  it('releases a camera that nobody sits down in front of', () => {
    const h = new Harness().send({ type: 'start' }).cameraUp().run(110_000, { quality: 'no-face' });
    expect(h.camera.open).toBe(false);
    expect(h.snap.calibration?.step).toBe('failed');
  });

  it('cannot start two sessions', () => {
    const h = new Harness().begin();
    const { starts } = h.camera;
    h.send({ type: 'start' }).send({ type: 'start' });
    expect(h.camera.starts).toBe(starts);
  });
});

describe('active time', () => {
  it('excludes pauses, and releases the camera during them', () => {
    const h = new Harness().begin().run(10_000);
    const before = h.send({ type: 'pause' }).snap.activeMs;
    expect(h.camera.open).toBe(false);
    h.run(60_000);
    expect(h.snap.activeMs).toBe(before);
    h.send({ type: 'resume' });
    expect(h.camera).toMatchObject({ open: true, preview: false });
    h.cameraUp().run(5_000);
    expect(h.snap.activeMs).toBeCloseTo(before + 5_000, -2);
  });

  it('pauses on lock and needs an explicit resume', () => {
    const h = new Harness().begin().run(5_000);
    h.controller.systemPause();
    expect(h.snap).toMatchObject({ phase: 'paused', pauseReason: 'system' });
    h.run(30_000);
    expect(h.snap.phase).toBe('paused');
  });

  it('never counts sleep, even if no suspend event arrives', () => {
    const h = new Harness().begin().run(5_000);
    const before = h.snap.activeMs;
    h.now += minutes(90);
    h.controller.tick();
    expect(h.snap.phase).toBe('paused');
    expect(h.snap.activeMs - before).toBeLessThan(config.session.maxTickGapMs);
  });

  it('discards a short stall without pausing', () => {
    const h = new Harness({ settings: { cameraCues: false } }).send({ type: 'start' }).run(5_000);
    h.now += 12_000;
    h.controller.tick();
    expect(h.snap).toMatchObject({ phase: 'studying', activeMs: 5_000 });
  });

  it('excludes the game and a mid-session calibration', () => {
    const h = new Harness().begin().run(minutes(2)).longClosure();
    h.send({ type: 'prompt-play', id: h.snap.prompt!.id });
    const before = h.snap.activeMs;
    h.run(9_000);
    expect(h.snap.activeMs).toBe(before);
    h.send({ type: 'game-finished', token: h.snap.game!.token, completed: true });
    h.send({ type: 'recalibrate' }).cameraUp();
    const paused = h.snap.activeMs;
    h.run(3_000);
    expect(h.snap.activeMs).toBe(paused);
  });

  it('turning cues off mid-session releases the camera and keeps the timer', () => {
    const h = new Harness().begin().run(5_000).send({ type: 'set-cues', on: false });
    expect(h.camera.open).toBe(false);
    expect(h.snap.phase).toBe('studying');
    h.run(5_000).send({ type: 'set-cues', on: true });
    expect(h.snap.phase).toBe('calibrating');
    h.cameraUp().run(4_300);
    expect(h.snap.phase).toBe('studying');
  });

  it('keeps studying if the camera is unplugged', () => {
    const h = new Harness().begin().run(5_000);
    h.controller.cameraFailed(h.camera.token, 'disconnected');
    h.run(5_000);
    expect(h.snap).toMatchObject({ phase: 'studying', camera: { status: 'failed', error: 'disconnected' } });
  });
});

describe('resuming with an old baseline', () => {
  it('asks for recalibration instead of adopting a different view', () => {
    const h = new Harness().begin().run(5_000).send({ type: 'pause' }).send({ type: 'resume' }).cameraUp();
    h.run(3_000, { left: 0.6, right: 0.6, blink: 0.4 });
    expect(h.snap.camera.status).toBe('view-changed');
    h.send({ type: 'recalibrate' }).cameraUp().run(4_300).run(3_000);
    expect(h.snap.camera.status).toBe('watching');
  });

  it('says so when nobody is in view after a resume', () => {
    const h = new Harness().begin().run(5_000);
    h.send({ type: 'pause' }).run(20_000, null).send({ type: 'resume' }).cameraUp();
    h.run(1_000, { quality: 'no-face' });
    expect(h.snap.camera.status).toBe('settling');
    h.run(5_000, { quality: 'no-face' });
    expect(h.snap.camera.status).toBe('unclear');
    h.run(5_000);
    expect(h.snap.camera.status).toBe('watching');
  });

  it('remembers when a face was last seen, so that a forgotten session can let the Mac sleep', () => {
    const h = new Harness().begin().run(5_000);
    expect(h.now - h.controller.lastSign).toBeLessThan(200);
    h.run(minutes(3), { quality: 'no-face' });
    expect(h.now - h.controller.lastSign).toBeGreaterThan(minutes(3) - 500);
    h.send({ type: 'pause' }).send({ type: 'resume' });
    expect(h.now - h.controller.lastSign).toBeLessThan(200);
  });

  it('shows the window when resuming from the menu bar needs a calibration, and only then', () => {
    const h = new Harness().begin().run(5_000);
    h.send({ type: 'pause' }).send({ type: 'resume' });
    expect(h.snap.phase).toBe('studying');
    expect(h.mainVisible).toBe(false);
    h.send({ type: 'pause' });
    h.now += minutes(60);
    h.send({ type: 'resume' });
    expect(h.snap.phase).toBe('calibrating');
    expect(h.mainVisible).toBe(true);
  });

  it('calibrates again after a long pause or a change of camera', () => {
    const h = new Harness().begin().send({ type: 'pause' });
    h.now += minutes(45);
    h.send({ type: 'resume' });
    expect(h.snap.phase).toBe('calibrating');
    const g = new Harness().begin().send({ type: 'pause' }).send({ type: 'set-device', id: 'other' }).send({ type: 'resume' });
    expect(g.snap.phase).toBe('calibrating');
  });
});

describe('prompts', () => {
  it('stay silent for an hour of ordinary study', () => {
    const h = new Harness().begin();
    for (let i = 0; i < 900; i++) h.run(3_800).run(200, closedPose);
    expect(h.snap.prompt).toBeNull();
    expect(h.controller.episodeCount).toBe(0);
  });

  it('record a cue in the first minute without interrupting', () => {
    const h = new Harness().begin().run(20_000).longClosure();
    expect(h.snap.prompt).toBeNull();
    expect(h.controller.episodeCount).toBe(1);
    // The refused cue is not shown later.
    h.run(minutes(3));
    expect(h.snap.prompt).toBeNull();
  });

  it('appear in the panel, or in the app when it is visible, but never both', () => {
    const h = new Harness().begin().run(minutes(1.2)).longClosure();
    expect(h.snap.prompt?.surface).toBe('panel');
    expect(h.panel).toBe('prompt');
    const g = new Harness().begin();
    g.mainVisible = true;
    g.run(minutes(1.2)).longClosure();
    expect(g.snap.prompt?.surface).toBe('main');
    expect(g.panel).toBe('hidden');
  });

  it('fall back to a notification', () => {
    const h = new Harness().begin();
    h.panelWorks = false;
    h.run(minutes(1.2)).longClosure();
    expect(h.notifications).toBe(1);
    expect(h.snap.prompt?.surface).toBe('notification');
  });

  it('fade after 12 seconds, start the cooldown and count as nothing', () => {
    const h = new Harness().begin().run(minutes(1.2)).longClosure().run(11_000);
    expect(h.snap.prompt).not.toBeNull();
    h.run(1_500);
    expect(h.snap.prompt).toBeNull();
    expect(h.panel).toBe('hidden');
    h.run(minutes(3)).longClosure();
    expect(h.snap.prompt).toBeNull();
    h.run(minutes(6)).longClosure();
    expect(h.snap.prompt).not.toBeNull();
  });

  it('do not appear when muted', () => {
    const h = new Harness().begin().send({ type: 'set-muted', on: true }).run(minutes(2)).longClosure();
    expect(h.snap.prompt).toBeNull();
    expect(h.controller.episodeCount).toBe(1);
  });

  it('remove a false alarm from the score', () => {
    const h = new Harness().begin().run(minutes(3)).longClosure();
    h.send({ type: 'prompt-false-alarm', id: h.snap.prompt!.id }).run(minutes(1)).send({ type: 'end' });
    expect(h.snap.summary!.record).toMatchObject({ flaggedMs: 0, cueTimes: [] });
  });

  it('lead to a break that waits for an explicit resume', () => {
    const h = new Harness().begin().run(minutes(2)).longClosure();
    h.send({ type: 'prompt-break', id: h.snap.prompt!.id });
    expect(h.snap).toMatchObject({ phase: 'paused', pauseReason: 'break' });
    expect(h.camera.open).toBe(false);
    h.run(minutes(20));
    expect(h.snap.phase).toBe('paused');
  });

  it('offer a break instead of a third game', () => {
    const h = new Harness().begin().run(minutes(1.2)).longClosure().play();
    h.run(minutes(8.2)).longClosure().play();
    h.run(minutes(8.2)).longClosure();
    expect(h.snap.prompt?.offer).toBe('break');
    h.send({ type: 'prompt-play', id: h.snap.prompt!.id });
    expect(h.snap.phase).toBe('studying');
  });
});

describe('the game', () => {
  const playing = () => {
    const h = new Harness().begin().run(minutes(2)).longClosure();
    return h.send({ type: 'prompt-play', id: h.snap.prompt!.id });
  };

  it('suspends analysis, then resumes studying by itself', () => {
    const h = playing();
    expect(h.snap.phase).toBe('playing');
    expect(h.camera.inference).toBe(false);
    expect(h.panel).toBe('game');
    h.send({ type: 'game-finished', token: h.snap.game!.token, completed: true });
    expect(h.snap.phase).toBe('studying');
    expect(h.camera.inference).toBe(true);
    expect(h.panel).toBe('hidden');
  });

  it('cannot reopen a session that was ended or paused meanwhile', () => {
    for (const type of ['end', 'pause'] as const) {
      const h = playing();
      const { token } = h.snap.game!;
      h.send({ type });
      const { starts } = h.camera;
      h.send({ type: 'game-finished', token, completed: true });
      expect(h.snap.phase).toBe(type === 'end' ? 'reviewing' : 'paused');
      expect(h.camera).toMatchObject({ open: false, starts });
    }
  });

  it('counts completed games only', () => {
    const h = playing();
    h.send({ type: 'game-finished', token: h.snap.game!.token, completed: false }).send({ type: 'end' });
    expect(h.snap.summary!.record.resets).toBe(0);
  });

  it('calibrates for a camera that was chosen during the game', () => {
    const h = playing().send({ type: 'set-device', id: 'other' });
    expect(h.snap.phase).toBe('playing');
    h.send({ type: 'game-finished', token: h.snap.game!.token, completed: true });
    expect(h.snap).toMatchObject({ phase: 'calibrating', calibration: { step: 'starting', inSession: true } });
    expect(h.cameraUp().run(4_300).snap.phase).toBe('studying');
  });

  it('recovers if the game never reports back', () => {
    const h = playing().run(31_000);
    expect(h.snap.phase).toBe('studying');
  });
});

describe('ending', () => {
  it('releases the camera, saves once and updates the same record', () => {
    const h = new Harness().begin().send({ type: 'set-goal', goal: '  Least squares ' }).run(minutes(3)).send({ type: 'end' });
    expect(h.camera.open).toBe(false);
    expect(h.snap.phase).toBe('reviewing');
    expect(h.mainVisible).toBe(true);
    h.send({ type: 'end' }).send({ type: 'answer', productivity: 75 });
    h.send({ type: 'edit-answer' }).send({ type: 'answer', productivity: 100 });
    expect(h.records.size).toBe(1);
    const [record] = h.records.values();
    expect(record).toMatchObject({ goal: 'Least squares', productivity: 100, cameraUsed: true });
    expect(record!.observedMs / record!.activeMs).toBeGreaterThan(0.95);
    h.send({ type: 'done' });
    expect(h.snap).toMatchObject({ phase: 'idle', goal: '', activeMs: 0 });
  });

  it('does not call someone alert whose blinks it never saw', () => {
    const observed = (ms: number, blinks: boolean, dim = false): number => {
      const h = new Harness().begin().run(ms, { dim }, { blinks }).send({ type: 'end' });
      return h.snap.summary!.record.observedMs;
    };
    expect(observed(minutes(10), true)).toBeGreaterThan(minutes(9.5));
    expect(observed(minutes(10), false)).toBe(0);
    // A few minutes without a blink say nothing yet, and dim light blurs blinks.
    expect(observed(minutes(4), false)).toBeGreaterThan(minutes(3.5));
    expect(observed(minutes(10), false, true)).toBeGreaterThan(minutes(9.5));
  });

  it('trusts the camera once it has seen a real closure', () => {
    const h = new Harness().begin().run(5_000).longClosure().run(minutes(10), {}, { blinks: false }).send({ type: 'end' });
    expect(h.snap.summary!.record.observedMs).toBeGreaterThan(minutes(9.5));
  });

  it('works while paused and straight after starting', () => {
    const h = new Harness().begin().run(5_000).send({ type: 'pause' }).send({ type: 'end' });
    expect(h.snap.phase).toBe('reviewing');
    const quick = new Harness({ settings: { cameraCues: false } }).send({ type: 'start' }).send({ type: 'end' });
    expect(quick.snap).toMatchObject({ phase: 'reviewing', summary: { saved: false } });
    expect(quick.records.size).toBe(0);
  });

  it('returns home if nothing was studied', () => {
    const h = new Harness().send({ type: 'start' }).send({ type: 'end' });
    expect(h.snap.phase).toBe('idle');
    const g = new Harness().send({ type: 'start' });
    g.controller.systemPause();
    expect(g.snap.phase).toBe('paused');
    g.send({ type: 'end' });
    expect(g.snap.phase).toBe('idle');
    expect(g.records.size).toBe(0);
  });

  it('respects a disabled history and never saves a simulation', () => {
    for (const options of [{ settings: { historyEnabled: false } }, { simulation: true }]) {
      const h = new Harness(options).begin().run(minutes(1)).send({ type: 'end' }).send({ type: 'answer', productivity: 50 });
      expect(h.snap.phase).toBe('complete');
      expect(h.saves).toBe(0);
    }
  });

  it('keeps the draft and says so when the disk is full, and tries again with the answer', () => {
    const h = new Harness().begin().run(minutes(2));
    h.diskFull = true;
    h.send({ type: 'end' });
    expect(h.snap.summary).toMatchObject({ saved: true, failed: true });
    expect(h.draft?.id).toBe(h.snap.summary!.record.id);
    h.send({ type: 'answer', productivity: 50 });
    expect(h.snap.summary!.failed).toBe(true);
    expect(h.draft).toMatchObject({ productivity: 50 });

    h.diskFull = false;
    h.send({ type: 'edit-answer' }).send({ type: 'answer', productivity: 75 });
    expect(h.snap.summary).toMatchObject({ saved: true, failed: false });
    expect(h.draft).toBe(null);
    expect([...h.records.values()]).toMatchObject([{ productivity: 75 }]);
  });

  it('does not bring back an unsaved session that was deleted', () => {
    const h = new Harness().begin().run(minutes(2));
    h.diskFull = true;
    h.send({ type: 'end' }).send({ type: 'answer', productivity: 50 });
    h.controller.recordChanged(h.snap.summary!.record.id, undefined);
    expect(h.draft).toBe(null);
    expect(h.snap.summary).toMatchObject({ saved: false, failed: false });
  });

  it('keeps an unfinished session when quitting', () => {
    const h = new Harness().begin().run(minutes(1));
    h.controller.shutdown();
    expect(h.camera.open).toBe(false);
    expect([...h.records.values()][0]).toMatchObject({ productivity: null });
  });

  it('spreads flags over the right blocks through a pause', () => {
    const h = new Harness().begin().run(30_000).send({ type: 'pause' }).run(50_000).send({ type: 'resume' }).cameraUp();
    h.run(minutes(3)).longClosure().run(minutes(1)).send({ type: 'end' });
    const { cueTimes, flaggedMs } = h.snap.summary!.record;
    expect(cueTimes).toHaveLength(1);
    expect(cueTimes[0]).toBeGreaterThan(minutes(3.4));
    expect(cueTimes[0]).toBeLessThan(minutes(3.6));
    expect(flaggedMs).toBeGreaterThan(9_000);
    expect(flaggedMs).toBeLessThanOrEqual(30_000);
  });
});

describe('a session that is cut off', () => {
  it('is kept on disk every minute and on pause, until it ends', () => {
    const h = new Harness().begin().run(30_000);
    expect(h.draft).toBeNull();
    h.run(minutes(3));
    expect(h.draft!.activeMs).toBeGreaterThan(minutes(2.4));
    h.send({ type: 'pause' });
    expect(h.draft!.activeMs).toBe(h.snap.activeMs);
    h.send({ type: 'end' });
    expect(h.draft).toBeNull();
    expect(h.records.size).toBe(1);
  });

  it('is not kept when history is off or simulated', () => {
    const off = new Harness({ settings: { historyEnabled: false } }).begin().run(minutes(3));
    expect(off.draft).toBeNull();
    const simulated = new Harness({ simulation: true }).begin().run(minutes(3));
    expect(simulated.draft).toBeNull();
    const h = new Harness().begin().run(minutes(3)).send({ type: 'set-history', on: false });
    expect(h.draft).toBeNull();
  });
});

describe('choices', () => {
  const dipped = { drop: 0.28, pitchDown: 18 };
  const dip = (h: Harness): Harness =>
    h.run(8_000, dipped).run(900, { ...closedPose, ...dipped }).run(8_000, dipped);

  it('turn the head position cue off while writing, also after a new calibration, until the session ends', () => {
    expect(dip(new Harness().begin().run(minutes(2))).snap.prompt?.kind).toBe('head-dip');
    const h = new Harness().begin().run(minutes(2)).send({ type: 'set-writing', on: true });
    expect(dip(h).snap.prompt).toBeNull();
    h.send({ type: 'recalibrate' }).cameraUp().run(4_300);
    expect(h.snap).toMatchObject({ phase: 'studying', writing: true });
    expect(dip(h).snap.prompt).toBeNull();
    expect(h.controller.episodeCount).toBe(0);
    expect(h.send({ type: 'end' }).snap.writing).toBe(false);
  });

  it('keep the prompt open while its menu is in use', () => {
    const h = new Harness().begin().run(minutes(2)).longClosure();
    const { id } = h.snap.prompt!;
    h.send({ type: 'prompt-hold', id: id + 1 }).run(5_000).send({ type: 'prompt-hold', id }).run(29_000);
    expect(h.snap.prompt?.id).toBe(id);
    expect(h.run(1_500).snap.prompt).toBeNull();
  });

  it('answer only the prompt they were made for', () => {
    const h = new Harness().begin().run(minutes(2)).longClosure();
    const id = h.snap.prompt!.id;
    for (const type of ['prompt-dismiss', 'prompt-break', 'prompt-play', 'prompt-false-alarm'] as const) {
      h.send({ type, id: id + 1 });
    }
    expect(h.snap).toMatchObject({ phase: 'studying', prompt: { id } });
    expect(h.send({ type: 'prompt-dismiss', id }).snap.prompt).toBeNull();
    expect(h.panel).toBe('hidden');
  });

  it('are remembered', () => {
    const h = new Harness().send({ type: 'set-sensitivity', value: 'quiet' }).send({ type: 'set-history', on: false });
    expect(h.snap.settings).toMatchObject({ sensitivity: 'quiet', historyEnabled: false });
    h.controller.explainClose();
    expect(h.snap.closeNotice).toBe(true);
    h.send({ type: 'close-notice-seen', keep: false });
    expect(h.snap).toMatchObject({ closeNotice: false, settings: { closeExplained: false } });
    h.controller.explainClose();
    expect(h.send({ type: 'close-notice-seen', keep: true }).snap.settings.closeExplained).toBe(true);
  });

  it('count as a preference only when the camera is declined at the privacy question', () => {
    const asked = new Harness({ settings: { cameraExplained: false } }).send({ type: 'start' }).send({ type: 'timer-only' });
    expect(asked.snap).toMatchObject({ phase: 'studying', settings: { cameraCues: false } });
    const once = new Harness().send({ type: 'start' }).send({ type: 'timer-only' });
    expect(once.snap).toMatchObject({ phase: 'studying', settings: { cameraCues: true } });
  });
});

describe('the camera test in Settings', () => {
  const testing = (): Harness => new Harness().send({ type: 'test-camera', on: true }).cameraUp();

  it('shows the picture, watches for shut eyes, and closes the camera', () => {
    const h = testing().run(4_300);
    expect(h.camera).toMatchObject({ open: true, preview: true });
    expect(h.snap.eyeCheck?.step).toBe('shut');
    expect(h.run(2_500).run(1_500, closedPose).run(300).snap.eyeCheck?.step).toBe('seen');
    expect(h.send({ type: 'test-camera', on: false }).snap).toMatchObject({ cameraTest: false, eyeCheck: null });
    expect(h.camera.open).toBe(false);
  });

  it('ends when camera cues are turned off', () => {
    const h = testing().send({ type: 'set-cues', on: false });
    expect(h.snap).toMatchObject({ cameraTest: false, settings: { cameraCues: false } });
    expect(h.camera.open).toBe(false);
  });

  it('starts over with another camera', () => {
    const h = testing().run(6_800).run(1_500, closedPose).run(300).send({ type: 'set-device', id: 'b' });
    expect(h.snap).toMatchObject({ cameraTest: true, settings: { deviceId: 'b' } });
    expect(h.snap.eyeCheck?.step).not.toBe('seen');
    expect(h.camera).toMatchObject({ open: true, preview: true, starts: 2 });
  });

  it('ends when the camera fails, says why, and forgets it once cues are switched', () => {
    const h = testing();
    h.controller.cameraFailed(h.camera.token, 'busy');
    expect(h.snap).toMatchObject({ cameraTest: false, camera: { status: 'failed', error: 'busy' } });
    expect(h.send({ type: 'set-cues', on: true }).snap.camera.error).toBeNull();
  });
});

describe('late and early events', () => {
  it('ignores a camera that was already closed', () => {
    const h = new Harness().begin().run(minutes(2));
    const old = h.camera.token;
    h.send({ type: 'pause' }).send({ type: 'resume' }).cameraUp().run(6_000);
    h.controller.cameraFailed(old, 'busy');
    h.controller.cameraStarted(old, [{ id: 'x', label: 'Old' }]);
    expect(h.camera.open).toBe(true);
    expect(h.snap).toMatchObject({ camera: { status: 'watching', error: null }, settings: { devices: [] } });
  });

  it('reuses the baseline after a short pause late in a session', () => {
    const h = new Harness().begin().run(minutes(40)).send({ type: 'pause' });
    h.now += minutes(5);
    expect(h.send({ type: 'resume' }).snap.phase).toBe('studying');
  });

  it('gives somebody who walked off the full 90 seconds to return', () => {
    const h = new Harness().send({ type: 'start' }).cameraUp().run(13_000, { quality: 'no-face' });
    expect(h.snap.calibration?.step).toBe('stalled');
    expect(h.run(85_000, { quality: 'no-face' }).camera.open).toBe(true);
    expect(h.run(8_000, { quality: 'no-face' }).camera.open).toBe(false);
  });

  it('does not count a game that never reported back', () => {
    const h = new Harness().begin().run(minutes(2)).longClosure();
    h.send({ type: 'prompt-play', id: h.snap.prompt!.id }).run(31_000);
    expect(h.snap.phase).toBe('studying');
    expect(h.send({ type: 'end' }).snap.summary?.record.resets).toBe(0);
  });

  it('closes everything on quitting, whatever was going on', () => {
    const h = new Harness().begin().run(minutes(2)).longClosure();
    h.controller.shutdown();
    expect(h.camera.open).toBe(false);
    expect(h.panel).toBe('hidden');
    const testing = new Harness().send({ type: 'test-camera', on: true });
    testing.controller.shutdown();
    expect(testing.camera.open).toBe(false);
  });
});
