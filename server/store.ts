import { rename, writeFile } from 'node:fs/promises';
import { mkdirSync, readFileSync, renameSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomInt } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { readJson, writeAtomic } from './files.ts';
import { initialState, maxScore, reduce, restore, type Action, type GameId, type MatchState } from '../shared/game.ts';
import { undoTimer } from '../shared/timer.ts';

const HISTORY = 100;
const SAVE_DELAY_MS = 100;
const TAP_MERGE_MS = 1500;
const RETRY_MS = 2000;

function load(file: string): MatchState {
  const base = initialState();
  if (!existsSync(file)) return base;
  try {
    return restore(JSON.parse(readFileSync(file, 'utf8')));
  } catch (err) {
    renameSync(file, `${file}.corrupt-${Date.now()}`);
    console.warn('The saved state could not be read, starting fresh. A copy was kept.', err);
    return base;
  }
}

type Tap = { game: GameId; side: number; delta: number };
/** One operator action: the state before it, and the player taps that arrived after it. */
type Step = { state: MatchState; key: string | null; at: number; swapped: boolean; taps: Tap[] };

function addTap(taps: Tap[], tap: Tap) {
  const same = taps.find((t) => t.game === tap.game && t.side === tap.side);
  if (same) same.delta += tap.delta;
  else taps.push(tap);
}

/** Single source of truth for the score. Quick taps are combined into one write to disk. */
export class Store {
  state: MatchState;
  private history: Step[] = [];
  private listeners = new Set<() => void>();
  private file: string;
  private saved: MatchState;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private writing: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.file = join(dataDir, 'state.json');
    this.state = load(this.file);
    this.saved = this.state;
  }

  get canUndo() { return this.history.length > 0; }
  onChange(fn: () => void) { this.listeners.add(fn); }

  /** `fromPlayer`: a tap from a phone. It is not an Undo step, and it survives when the operator presses Undo. */
  dispatch(action: Action, fromPlayer = false) {
    const next = reduce(this.state, action);
    // Actions that change nothing must not become empty Undo steps.
    if (next === this.state || isDeepStrictEqual(next, this.state)) return;
    const last = this.history.at(-1);
    if (fromPlayer && action.type === 'score') {
      const { game, side } = action;
      if (last) addTap(last.taps, { game, side, delta: next.boards[game].scores[side] - this.state.boards[game].scores[side] });
      return this.commit(next);
    }
    // The clock keeps going when the operator takes back a score.
    if (action.type === 'timer') return this.commit(next);
    const key = action.type === 'score' ? `${action.game}|${action.side}` : null;
    const now = Date.now();
    // Quick operator taps on the same side count as one Undo step.
    if (key && last?.key === key && now - last.at < TAP_MERGE_MS) last.at = now;
    else this.history.push({ state: this.state, key, at: now, swapped: action.type === 'swapSides', taps: [] });
    if (this.history.length > HISTORY) this.history.shift();
    this.commit(next);
  }

  /** Reverts the last operator action, then reapplies the player taps that arrived after it. */
  undo() {
    const step = this.history.pop();
    if (!step) return;
    const boards = { ...step.state.boards };
    const earlier = this.history.at(-1);
    for (const tap of step.taps) {
      // After "Swap sides", side 0 is the player who used to be on side 1.
      const side = step.swapped ? 1 - tap.side : tap.side;
      const board = boards[tap.game];
      boards[tap.game] = { ...board, scores: board.scores.map((n, i) => (i === side ? Math.min(maxScore(tap.game), Math.max(0, n + tap.delta)) : n)) };
      if (earlier) addTap(earlier.taps, { ...tap, side });
    }
    const { game, timer } = this.state;
    const switched = step.state.game !== game || step.state.boards[game].format !== this.state.boards[game].format;
    this.commit({ ...step.state, boards, timer: switched ? undoTimer(timer, step.state.timer, Date.now()) : timer });
  }

  private commit(next: MatchState) {
    this.state = next;
    for (const fn of this.listeners) fn();
    this.timer ??= setTimeout(() => void this.flush(), SAVE_DELAY_MS);
  }

  /** Writes unsaved state. Also called when the server shuts down. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.writing = this.writing.then(async () => {
      const state = this.state;
      if (state === this.saved) return;
      // On Windows, antivirus can briefly lock a file and make the rename fail.
      for (let attempt = 1; ; attempt++) {
        try {
          await writeFile(`${this.file}.tmp`, JSON.stringify(state));
          await rename(`${this.file}.tmp`, this.file);
          this.saved = state;
          return;
        } catch (err) {
          if (attempt === 6) {
            console.error('Could not save the score, retrying shortly:', err);
            this.timer ??= setTimeout(() => void this.flush(), RETRY_MS);
            this.timer.unref();
            return;
          }
          await new Promise((r) => setTimeout(r, 50 * attempt));
        }
      }
    });
    return this.writing;
  }
}

export function loadPin(dataDir: string): string {
  if (process.env.OVERLAY_PIN) return process.env.OVERLAY_PIN;
  const file = join(dataDir, 'config.json');
  const saved = readJson<{ pin?: unknown }>(file, {})?.pin;
  if (typeof saved === 'string' && saved) return saved;
  const pin = String(randomInt(100000, 1000000));
  mkdirSync(dataDir, { recursive: true });
  writeAtomic(file, { pin });
  return pin;
}
