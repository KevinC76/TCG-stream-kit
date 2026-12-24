import { rename, writeFile } from 'node:fs/promises';
import { mkdirSync, readFileSync, renameSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomInt } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { readJson, writeAtomic } from './files.ts';
import { initialState, reduce, restore, type Action, type MatchState } from '../shared/game.ts';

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
    renameSync(file, `${file}.rusak-${Date.now()}`);
    console.warn('State lama tidak terbaca, mulai dari awal. Salinannya disimpan.', err);
    return base;
  }
}

/** Satu sumber kebenaran untuk skor. Ketukan beruntun digabung menjadi satu penulisan ke disk. */
export class Store {
  state: MatchState;
  private history: { state: MatchState; tap: string | null; at: number }[] = [];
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

  dispatch(action: Action) {
    const next = reduce(this.state, action);
    // Aksi yang tidak mengubah apa pun tidak boleh menjadi langkah Undo kosong.
    if (next === this.state || isDeepStrictEqual(next, this.state)) return;
    const tap = action.type === 'score' ? `${action.game}|${action.side}` : null;
    const last = this.history.at(-1);
    const now = Date.now();
    // Ketukan beruntun di sisi yang sama dihitung satu langkah Undo.
    if (tap && last?.tap === tap && now - last.at < TAP_MERGE_MS) last.at = now;
    else this.history.push({ state: this.state, tap, at: now });
    if (this.history.length > HISTORY) {
      // Ketukan pemain dibuang lebih dulu, supaya langkah operator tidak terdorong keluar.
      const oldestTap = this.history.findIndex((h) => h.tap !== null);
      this.history.splice(Math.max(0, oldestTap), 1);
    }
    this.commit(next);
  }

  undo() {
    const previous = this.history.pop();
    if (previous) this.commit(previous.state);
  }

  private commit(next: MatchState) {
    this.state = next;
    for (const fn of this.listeners) fn();
    this.timer ??= setTimeout(() => void this.flush(), SAVE_DELAY_MS);
  }

  /** Menulis state yang belum tersimpan. Dipanggil juga saat server ditutup. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.writing = this.writing.then(async () => {
      const state = this.state;
      if (state === this.saved) return;
      // Di Windows, antivirus bisa mengunci file sesaat sehingga rename gagal.
      for (let attempt = 1; ; attempt++) {
        try {
          await writeFile(`${this.file}.tmp`, JSON.stringify(state));
          await rename(`${this.file}.tmp`, this.file);
          this.saved = state;
          return;
        } catch (err) {
          if (attempt === 6) {
            console.error('Gagal menyimpan skor, dicoba lagi sebentar lagi:', err);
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
