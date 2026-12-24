import { rename, writeFile } from 'node:fs/promises';
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomInt } from 'node:crypto';
import { GAME_IDS, initialState, isGame, reduce, type Action, type MatchState } from '../shared/game.ts';

const HISTORY = 100;
const SAVE_DELAY_MS = 100;

function writeAtomic(file: string, data: unknown) {
  writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2));
  renameSync(`${file}.tmp`, file);
}

function load(file: string): MatchState {
  const base = initialState();
  if (!existsSync(file)) return base;
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8')) as MatchState;
    if (!isGame(saved.game)) throw new Error('game tidak dikenal');
    const boards = { ...base.boards };
    for (const g of GAME_IDS) boards[g] = { ...boards[g], ...saved.boards?.[g] };
    return { ...base, ...saved, boards };
  } catch (err) {
    renameSync(file, `${file}.rusak-${Date.now()}`);
    console.warn('State lama tidak terbaca, mulai dari awal. Salinannya disimpan.', err);
    return base;
  }
}

/** Satu sumber kebenaran untuk skor. Ketukan beruntun digabung menjadi satu penulisan ke disk. */
export class Store {
  state: MatchState;
  private history: MatchState[] = [];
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
    if (next === this.state) return;
    this.history.push(this.state);
    if (this.history.length > HISTORY) this.history.shift();
    this.commit(next);
  }

  undo() {
    const previous = this.history.pop();
    if (previous) this.commit(previous);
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
          if (attempt === 6) return console.error('Gagal menyimpan skor:', err);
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
  if (existsSync(file)) {
    const { pin } = JSON.parse(readFileSync(file, 'utf8')) as { pin?: unknown };
    if (typeof pin === 'string' && pin) return pin;
  }
  const pin = String(randomInt(100000, 1000000));
  mkdirSync(dataDir, { recursive: true });
  writeAtomic(file, { pin });
  return pin;
}
