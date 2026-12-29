/** Round timer. The server's clock decides, so every screen shows the same time. */
export interface Timer {
  /** Off = the timer is hidden on every screen. */
  enabled: boolean;
  /** Switched off by an untimed format, not by the operator. */
  byFormat: boolean;
  /** Full length, used by reset. */
  minutes: number;
  /** Server time in ms when it reaches 0; null while paused. */
  endsAt: number | null;
  /** Time left in ms while paused. */
  left: number;
}

export type TimerAction = { type: 'timer' } & (
  | { op: 'on' | 'off' | 'start' | 'pause' | 'reset' }
  /** Sets the full length and resets. */
  | { op: 'length'; minutes: number }
  /** Adds or removes minutes, also while running. */
  | { op: 'add'; minutes: number });

export const DEFAULT_MINUTES = 50;
export const MAX_MINUTES = 240;
const MIN = 60_000;
const cap = (ms: number) => Math.min(MAX_MINUTES * MIN, Math.max(0, ms));
const isMinutes = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= MAX_MINUTES;

export const newTimer = (minutes = DEFAULT_MINUTES): Timer => ({ enabled: true, byFormat: false, minutes, endsAt: null, left: minutes * MIN });

/** Time left in ms, never below 0. `now` is server time. */
export const timeLeft = (t: Timer, now: number) => (t.endsAt === null ? t.left : cap(t.endsAt - now));

/** 49:05, or 1:10:00 from one hour. Rounds up, so 0:00 only shows when the time is really over. */
export function clockText(ms: number): string {
  const s = Math.ceil(ms / 1000);
  const [h, m] = [Math.floor(s / 3600), Math.floor(s / 60) % 60];
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

/** Returns the same timer if the action is invalid or changes nothing. */
export function reduceTimer(t: Timer, a: TimerAction, now: number): Timer {
  const left = timeLeft(t, now);
  switch (a.op) {
    // Turning it off also stops it, so it never runs unseen.
    case 'off': return t.enabled || t.byFormat ? { ...t, enabled: false, byFormat: false, endsAt: null, left } : t;
    // In an untimed format the old round's clock is still there, hidden. Turning it on is for something new.
    case 'on': return t.enabled ? t : { ...t, enabled: true, byFormat: false, ...(t.byFormat && full(t.minutes)) };
    case 'start': return t.enabled && t.endsAt === null && left > 0 ? { ...t, endsAt: now + left } : t;
    case 'pause': return t.endsAt === null ? t : { ...t, endsAt: null, left };
    case 'reset': return { ...t, endsAt: null, left: t.minutes * MIN };
    case 'length': return isMinutes(a.minutes) ? { ...t, minutes: a.minutes, endsAt: null, left: a.minutes * MIN } : t;
    case 'add': {
      if (!Number.isInteger(a.minutes) || Math.abs(a.minutes) > MAX_MINUTES) return t;
      const next = cap(left + a.minutes * MIN);
      return t.endsAt === null ? { ...t, left: next } : { ...t, endsAt: now + next };
    }
    default: return t;
  }
}

/** Started and not over yet. Such a clock belongs to a round, so nothing else may touch it. */
const inUse = (t: Timer, now: number) => { const left = timeLeft(t, now); return left > 0 && (t.endsAt !== null || t.left !== t.minutes * MIN); };
const full = (minutes: number) => ({ minutes, endsAt: null, left: minutes * MIN });

/** The length that belongs to a format; 0 minutes = untimed, which hides the timer until a timed format follows. */
export function timerFor(t: Timer, now: number, minutes = DEFAULT_MINUTES): Timer {
  const busy = inUse(t, now);
  // The clock itself is kept: after a wrong click, Undo or the right format brings the round's time back.
  if (minutes === 0) return t.enabled ? { ...t, enabled: false, byFormat: true } : t;
  // A clock in use keeps its time, but Reset uses the new length.
  return { ...t, ...(busy ? { minutes } : full(minutes)), enabled: t.enabled || t.byFormat, byFormat: false };
}

/** Undo of another game or format also takes back its round time, but never a clock in use or the operator's own on/off choice. */
export function undoTimer(t: Timer, before: Timer, now: number): Timer {
  const auto = (x: Timer) => x.enabled || x.byFormat;
  const { enabled, byFormat } = auto(t) && auto(before) ? before : t;
  return { ...t, enabled, byFormat, ...(inUse(t, now) ? { minutes: before.minutes } : full(before.minutes)) };
}

export function restoreTimer(saved: any): Timer {
  const minutes = isMinutes(saved?.minutes) ? saved.minutes : DEFAULT_MINUTES;
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  return {
    enabled: saved?.enabled !== false, byFormat: saved?.enabled === false && saved.byFormat === true, minutes,
    endsAt: num(saved?.endsAt) ? saved.endsAt : null,
    left: num(saved?.left) ? cap(saved.left) : minutes * MIN,
  };
}
