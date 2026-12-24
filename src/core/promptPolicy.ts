import { config } from '../shared/config';
import type { Cue, Sensitivity } from './types';

/**
 * Decides whether a detected cue may interrupt. Detection records evidence
 * whether or not a prompt is allowed, and a refused cue is never queued.
 */

const p = config.prompts;

export type PromptOffer = 'reset' | 'break';
export type SuppressedBy =
  | 'not-studying'
  | 'prompt-open'
  | 'muted'
  | 'grace-period'
  | 'sensitivity'
  | 'writing'
  | 'false-alarm'
  | 'cooldown'
  | 'hourly-cap';

export interface PolicyContext {
  studying: boolean;
  promptOpen: boolean;
  /** Active study time, which cooldowns are measured in. */
  activeMs: number;
  /** Monotonic time, which the rolling hour is measured in. */
  now: number;
  sensitivity: Sensitivity;
  writing: boolean;
}

export type Decision = { show: true; offer: PromptOffer } | { show: false; reason: SuppressedBy };

export class PromptPolicy {
  muted = false;
  private cooldownFrom: number | null = null;
  private suppressedUntil = 0;
  private shownAt: number[] = [];
  private resets: number[] = [];

  evaluate(cue: Cue, ctx: PolicyContext): Decision {
    const no = (reason: SuppressedBy): Decision => ({ show: false, reason });
    if (!ctx.studying) return no('not-studying');
    if (ctx.promptOpen) return no('prompt-open');
    if (this.muted) return no('muted');
    if (cue.level !== ctx.sensitivity) return no('sensitivity');
    if (cue.kind === 'head-dip' && ctx.sensitivity === 'quiet') return no('sensitivity');
    if (cue.kind === 'head-dip' && ctx.writing) return no('writing');
    if (ctx.activeMs < p.gracePeriodMs) return no('grace-period');
    if (ctx.activeMs < this.suppressedUntil) return no('false-alarm');
    const cooldown = ctx.sensitivity === 'quiet' ? p.quiet.cooldownMs : p.cooldownMs;
    if (this.cooldownFrom !== null && ctx.activeMs - this.cooldownFrom < cooldown) return no('cooldown');
    this.shownAt = this.shownAt.filter((t) => ctx.now - t < p.hourMs);
    if (this.shownAt.length >= p.maxPerHour) return no('hourly-cap');

    const recentResets = this.resets.filter((t) => ctx.activeMs - t <= p.resetWindowMs);
    return { show: true, offer: recentResets.length >= p.resetsBeforeBreak ? 'break' : 'reset' };
  }

  shown(activeMs: number, now: number): void {
    this.shownAt.push(now);
    this.cooldownFrom = activeMs;
  }

  /** Any answer, or no answer, restarts the cooldown. */
  closed(activeMs: number): void {
    this.cooldownFrom = activeMs;
  }

  falseAlarm(activeMs: number): void {
    this.suppressedUntil = activeMs + p.falseAlarmSuppressMs;
  }

  resetCompleted(activeMs: number): void {
    this.resets.push(activeMs);
  }
}
