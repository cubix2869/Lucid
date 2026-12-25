import { copyFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../shared/config';
import { defaultSettings, type CameraDevice, type SessionRecord, type Settings } from '../shared/types';

/**
 * Small JSON files in the app's own data folder: settings, session summaries,
 * and the summary so far of a session that has not ended. No frames, landmarks
 * or eye measurements are ever written.
 */

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

function readRecord(value: unknown): SessionRecord | null {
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

function readSettings(value: unknown): Settings {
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

const DRAFT = 'unfinished.json';

export class Store {
  private current: Settings;
  private records: SessionRecord[];
  /** The history on disk is older than `records`, because the disk refused the last save. */
  private behind = false;
  /** The session in the draft on disk. */
  private drafted: string | null = null;

  constructor(private readonly folder: string) {
    mkdirSync(folder, { recursive: true });
    this.current = readSettings(this.read('settings.json'));
    const history = this.read('history.json');
    const list = isObject(history) && Array.isArray(history.records) ? history.records : [];
    this.records = list.map(readRecord).filter((r) => r !== null);
    // The next save would drop whatever this version cannot read, so keep a copy.
    if (history !== null && (!isObject(history) || history.schema !== 1 || this.records.length < list.length)) {
      this.setAside('history.json');
    }
    this.recoverDraft();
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

  /** False if the disk refused it. The next save of a session or a draft then tries again. */
  saveRecord(record: SessionRecord): boolean {
    const others = this.records.filter((r) => r.id !== record.id);
    return this.setRecords([record, ...others].sort((a, b) => b.startedAt - a.startedAt));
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

  /** The running session's summary so far, or null once it has ended. */
  saveDraft(record: SessionRecord | null): void {
    if (this.behind) this.setRecords(this.records);
    // Until the history can be written, an earlier session may exist only in the draft.
    if (this.behind && this.draftIsFinished() && record?.id !== this.drafted) return;
    if (!record) this.removeDraft();
    else if (this.write(DRAFT, record)) this.drafted = record.id;
  }

  private draftIsFinished(): boolean {
    return this.records.some((r) => r.id === this.drafted);
  }

  private removeDraft(): void {
    try {
      rmSync(join(this.folder, DRAFT), { force: true });
      this.drafted = null;
    } catch (error) {
      console.error(`Could not remove ${DRAFT}`, error);
    }
  }

  /** A draft that is still here at startup belongs to a session that was cut off. */
  private recoverDraft(): void {
    const draft = readRecord(this.read(DRAFT));
    if (!draft) return;
    this.drafted = draft.id;
    if (this.draftIsFinished() || this.saveRecord(draft)) this.removeDraft();
  }

  private setRecords(records: SessionRecord[]): boolean {
    const wasFinished = this.draftIsFinished();
    this.records = records.slice(0, config.session.historyLimit);
    this.behind = !this.write('history.json', { schema: 1, records: this.records });
    // Its session has reached the history, or was deleted from it.
    if (wasFinished && !(this.behind && this.draftIsFinished())) this.removeDraft();
    return !this.behind;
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
      this.setAside(name);
      return null;
    }
  }

  /** Keeps a file that cannot be read in full, before anything overwrites it. */
  private setAside(name: string): void {
    const path = join(this.folder, name);
    try {
      copyFileSync(path, `${path}.damaged`);
    } catch (error) {
      console.error(`Could not keep a copy of ${name}`, error);
    }
  }

  /** Writes to a temporary file first, so a crash cannot leave half a file. */
  private write(name: string, value: unknown): boolean {
    const path = join(this.folder, name);
    try {
      writeFileSync(`${path}.tmp`, JSON.stringify(value, null, 2), { mode: 0o600 });
      renameSync(`${path}.tmp`, path);
      return true;
    } catch (error) {
      console.error(`Could not save ${name}`, error);
      return false;
    }
  }
}
