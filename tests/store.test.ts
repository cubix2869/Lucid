import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { Store } from '../src/main/store';
import { defaultSettings, type SessionRecord } from '../src/shared/types';

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'lucid-'));
});
const record = (id: string, startedAt: number): SessionRecord => ({
  schema: 1,
  id,
  startedAt,
  endedAt: startedAt + 1,
  goal: '',
  activeMs: 60_000,
  observedMs: 0,
  flaggedMs: 0,
  cameraUsed: false,
  cueTimes: [],
  resets: 0,
  productivity: null,
});

describe('storage', () => {
  it('keeps settings and history across a restart, newest first', () => {
    const store = new Store(folder);
    store.updateSettings({ sensitivity: 'quiet', deviceId: 'cam' });
    store.saveRecord(record('a', 1));
    store.saveRecord(record('b', 2));
    store.rate('a', 75);
    const again = new Store(folder);
    expect(again.settings()).toMatchObject({ sensitivity: 'quiet', deviceId: 'cam' });
    expect(again.history().map((r) => [r.id, r.productivity])).toEqual([['b', null], ['a', 75]]);
  });

  it('replaces a record with the same id, and deleted records stay deleted', () => {
    const store = new Store(folder);
    store.saveRecord(record('a', 1));
    store.saveRecord({ ...record('a', 1), productivity: 50 });
    expect(store.history()).toHaveLength(1);
    store.delete('a');
    expect(new Store(folder).history()).toEqual([]);
    store.saveRecord(record('c', 3));
    store.clear();
    expect(new Store(folder).history()).toEqual([]);
  });

  it('sets a damaged file aside and drops malformed records', () => {
    writeFileSync(join(folder, 'settings.json'), '{oops');
    writeFileSync(join(folder, 'history.json'), JSON.stringify({ schema: 1, records: [record('ok', 1), { id: 5 }, null] }));
    const store = new Store(folder);
    expect(store.settings()).toEqual(defaultSettings);
    expect(existsSync(join(folder, 'settings.json.damaged'))).toBe(true);
    expect(store.history().map((r) => r.id)).toEqual(['ok']);
  });

  it.each([
    { id: '' },
    { activeMs: -1 },
    { startedAt: '1' },
    { resets: null },
    { productivity: 101 },
    { productivity: '50' },
    { schema: 2 },
  ])('does not trust a record with %j', (wrong) => {
    const records = [{ ...record('bad', 2), ...wrong }, { ...record('ok', 1), productivity: 100, cameraUsed: true, goal: 'Read' }];
    writeFileSync(join(folder, 'history.json'), JSON.stringify({ schema: 1, records }));
    expect(new Store(folder).history()).toEqual([records[1]]);
    expect(existsSync(join(folder, 'history.json.damaged'))).toBe(true);
  });

  it('drops malformed cameras and settings but keeps the rest', () => {
    const devices = [{ id: 'a', label: 'Desk' }, { id: 1, label: 'x' }, { id: 'b' }, null];
    writeFileSync(join(folder, 'settings.json'), JSON.stringify({ devices, deviceId: 7, sensitivity: 'loud', cameraCues: false }));
    const expected = { devices: [devices[0]], deviceId: null, sensitivity: 'standard', cameraCues: false };
    expect(new Store(folder).settings()).toMatchObject(expected);
  });

  it('makes no copy of a healthy file', () => {
    new Store(folder).saveRecord(record('a', 1));
    new Store(folder);
    expect(readdirSync(folder)).toEqual(['history.json']);
  });

  it('sorts by start time, and adds a recovered session only if it was not saved', () => {
    const store = new Store(folder);
    store.saveRecord(record('new', 9));
    store.saveRecord(record('old', 3));
    store.saveDraft({ ...record('old', 3), activeMs: 5 });
    const again = new Store(folder).history();
    expect(again.map((r) => r.id)).toEqual(['new', 'old']);
    expect(again[1]!.activeMs).toBe(60_000);
  });

  it('recovers a session that was cut off, once', () => {
    new Store(folder).saveDraft(record('cut', 5));
    const store = new Store(folder);
    expect(store.history().map((r) => r.id)).toEqual(['cut']);
    store.delete('cut');
    expect(new Store(folder).history()).toEqual([]);
    store.saveDraft(record('d', 6));
    store.saveDraft(null);
    expect(new Store(folder).history()).toEqual([]);
  });

  it('keeps a copy of history from another version before writing its own', () => {
    const newer = JSON.stringify({ schema: 2, records: [{ ...record('n', 1), schema: 2 }] });
    writeFileSync(join(folder, 'history.json'), newer);
    const store = new Store(folder);
    expect(store.history()).toEqual([]);
    store.saveRecord(record('a', 2));
    expect(readFileSync(join(folder, 'history.json.damaged'), 'utf8')).toBe(newer);
  });

  it('starts even when nothing can be read as a file', () => {
    mkdirSync(join(folder, 'settings.json'));
    mkdirSync(join(folder, 'history.json'));
    writeFileSync(join(folder, 'unfinished.json'), 'nonsense');
    const store = new Store(folder);
    expect(store.settings()).toEqual(defaultSettings);
    expect(store.history()).toEqual([]);
  });

  it('keeps the draft until its session is in the history', () => {
    new Store(folder).saveDraft(record('cut', 5));
    // A folder in the way of the temporary file stands in for a full disk.
    mkdirSync(join(folder, 'history.json.tmp'));
    const store = new Store(folder);
    expect(store.saveRecord(record('a', 9))).toBe(false);
    expect(readdirSync(folder)).toContain('unfinished.json');
    rmSync(join(folder, 'history.json.tmp'), { recursive: true });
    expect(new Store(folder).history().map((r) => r.id)).toEqual(['cut']);
    expect(readdirSync(folder)).toEqual(['history.json']);
  });

  it('saves an earlier session before a new draft takes its place', () => {
    const store = new Store(folder);
    mkdirSync(join(folder, 'history.json.tmp'));
    expect(store.saveRecord(record('a', 5))).toBe(false);
    store.saveDraft(record('a', 5));
    rmSync(join(folder, 'history.json.tmp'), { recursive: true });
    store.saveDraft(record('b', 9));
    // Lucid is cut off here.
    expect(new Store(folder).history().map((r) => r.id)).toEqual(['b', 'a']);
  });

  it('keeps a recovered session while the disk stays full, unless it is deleted', () => {
    new Store(folder).saveDraft(record('cut', 5));
    mkdirSync(join(folder, 'history.json.tmp'));
    // Another session starts, and is too short to keep.
    const store = new Store(folder);
    store.saveDraft(record('short', 9));
    store.saveDraft(null);
    const again = new Store(folder);
    expect(again.history().map((r) => r.id)).toEqual(['cut']);
    again.clear();
    rmSync(join(folder, 'history.json.tmp'), { recursive: true });
    expect(new Store(folder).history()).toEqual([]);
  });

  it('writes summaries only', () => {
    new Store(folder).saveRecord(record('a', 1));
    expect(readdirSync(folder)).toEqual(['history.json']);
    const [saved] = JSON.parse(readFileSync(join(folder, 'history.json'), 'utf8')).records;
    expect(Object.keys(saved).sort()).toEqual(Object.keys(record('a', 1)).sort());
  });
});
