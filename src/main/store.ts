import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../shared/config';
import { defaultSettings, type CameraDevice, type SessionRecord, type Settings } from '../shared/types';

/**
 * Two small JSON files in the app's own data folder: settings and session
 * summaries. No frames, landmarks or eye measurements are ever written.
 */

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

export function readRecord(value: unknown): SessionRecord | null {
  if (!isObject(value) || value.schema !== 1) return null;
  const v = value as Partial<SessionRecord>;
  const times = [v.startedAt, v.endedAt, v.activeMs, v.observedMs, v.flaggedMs, v.resets];
  if (typeof v.id !== 'string' || v.id === '' || !times.every(isTime)) return null;
  if (v.productivity !== null && !(isTime(v.productivity) && v.productivity <= 100)) return null;
  return {
    schema: 1,
    id: v.id,
    startedAt: v.startedAt!,
    endedAt: v.endedAt!,
    goal: typeof v.goal === 'string' ? v.goal.slice(0, config.session.goalMaxLength) : '',
    activeMs: v.activeMs!,
    observedMs: v.observedMs!,
    flaggedMs: v.flaggedMs!,
    cameraUsed: v.cameraUsed === true,
    cueTimes: Array.isArray(v.cueTimes) ? v.cueTimes.filter(isTime) : [],
    resets: v.resets!,
    productivity: v.productivity,
  };
}

export function readSettings(value: unknown): Settings {
  const v = isObject(value) ? value : {};
  const d = defaultSettings;
  const bool = (key: keyof Settings): boolean => (typeof v[key] === 'boolean' ? v[key] : (d[key] as boolean));
  const devices = Array.isArray(v.devices)
    ? v.devices.filter((x): x is CameraDevice => isObject(x) && typeof x.id === 'string' && typeof x.label === 'string')
    : [];
  return {
    schema: 1,
    cameraCues: bool('cameraCues'),
    cameraExplained: bool('cameraExplained'),
    deviceId: typeof v.deviceId === 'string' ? v.deviceId : null,
    devices,
    sensitivity: v.sensitivity === 'quiet' ? 'quiet' : 'standard',
    historyEnabled: bool('historyEnabled'),
    closeExplained: bool('closeExplained'),
  };
}

export class Store {
  private current: Settings;
  private records: SessionRecord[];

  constructor(private readonly folder: string) {
    mkdirSync(folder, { recursive: true });
    this.current = readSettings(this.read('settings.json'));
    const history = this.read('history.json');
    const list = isObject(history) && Array.isArray(history.records) ? history.records : [];
    this.records = list.map(readRecord).filter((r) => r !== null);
  }

  settings(): Settings {
    return this.current;
  }

  updateSettings(patch: Partial<Settings>): void {
    const next = { ...this.current, ...patch };
    if (JSON.stringify(next) === JSON.stringify(this.current)) return;
    this.current = next;
    this.write('settings.json', this.current);
  }

  /** Newest first. */
  history(): SessionRecord[] {
    return this.records;
  }

  saveRecord(record: SessionRecord): void {
    const others = this.records.filter((r) => r.id !== record.id);
    this.setRecords([record, ...others].sort((a, b) => b.startedAt - a.startedAt));
  }

  rate(id: string, productivity: number | null): void {
    this.setRecords(this.records.map((r) => (r.id === id ? { ...r, productivity } : r)));
  }

  delete(id: string): void {
    this.setRecords(this.records.filter((r) => r.id !== id));
  }

  clear(): void {
    this.setRecords([]);
  }

  private setRecords(records: SessionRecord[]): void {
    this.records = records.slice(0, config.session.historyLimit);
    this.write('history.json', { schema: 1, records: this.records });
  }

  private read(name: string): unknown {
    const path = join(this.folder, name);
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch {
      return null; // First run.
    }
    try {
      return JSON.parse(text);
    } catch {
      // Keep the damaged file for recovery instead of overwriting it.
      renameSync(path, `${path}.damaged`);
      return null;
    }
  }

  /** Writes to a temporary file first, so a crash cannot leave half a file. */
  private write(name: string, value: unknown): void {
    const path = join(this.folder, name);
    try {
      writeFileSync(`${path}.tmp`, JSON.stringify(value, null, 2), { mode: 0o600 });
      renameSync(`${path}.tmp`, path);
    } catch (error) {
      console.error(`Could not save ${name}`, error);
    }
  }
}
