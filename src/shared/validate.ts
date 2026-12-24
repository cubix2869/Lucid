import { config } from './config';
import type { Command, HistoryRequest } from './types';

/**
 * Runtime validation for everything that crosses from a renderer to the main
 * process. Unknown shapes return null and are ignored.
 */

type Field = (value: unknown) => boolean;
const bool: Field = (v) => typeof v === 'boolean';
const count: Field = (v) => Number.isSafeInteger(v) && (v as number) >= 0;
const text =
  (max: number): Field =>
  (v) =>
    typeof v === 'string' && v.length <= max;
const nullable =
  (field: Field): Field =>
  (v) =>
    v === null || field(v);
const rating: Field = (v) => v === 0 || v === 25 || v === 50 || v === 75 || v === 100;
const id = text(256);

const commands: Record<Command['type'], Record<string, Field>> = {
  start: {},
  'set-goal': { goal: text(config.session.goalMaxLength) },
  'allow-camera': {},
  'timer-only': {},
  'retry-camera': {},
  'cancel-start': {},
  pause: {},
  resume: {},
  end: {},
  recalibrate: {},
  'set-cues': { on: bool },
  'set-writing': { on: bool },
  'set-muted': { on: bool },
  'set-sensitivity': { value: (v) => v === 'standard' || v === 'quiet' },
  'set-history': { on: bool },
  'set-device': { id: nullable(id) },
  'test-camera': { on: bool },
  'prompt-play': { id: count },
  'prompt-break': { id: count },
  'prompt-dismiss': { id: count },
  'prompt-false-alarm': { id: count },
  'prompt-hold': { id: count },
  'game-finished': { token: count, completed: bool },
  answer: { productivity: nullable(rating) },
  'edit-answer': {},
  done: {},
  'close-notice-seen': { keep: bool },
};

const historyRequests: Record<HistoryRequest['type'], Record<string, Field>> = {
  list: {},
  rate: { id, productivity: nullable(rating) },
  delete: { id },
  clear: {},
};

function check<T>(schema: Record<string, Record<string, Field>>, value: unknown): T | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (typeof input.type !== 'string' || !Object.hasOwn(schema, input.type)) return null;
  const fields = schema[input.type]!;
  const output: Record<string, unknown> = { type: input.type };
  for (const [name, valid] of Object.entries(fields)) {
    if (!valid(input[name])) return null;
    output[name] = input[name];
  }
  return output as T;
}

export const parseCommand = (value: unknown): Command | null => check<Command>(commands, value);
export const parseHistoryRequest = (value: unknown): HistoryRequest | null =>
  check<HistoryRequest>(historyRequests, value);
