/** State pertandingan dan aturan perubahannya. Dipakai server, web, dan test. */

export const GAMES = {
  riftbound: { label: 'Riftbound', counter: 'Poin', start: 0, character: 'Legend', battlefield: true },
  fab: { label: 'Flesh and Blood', counter: 'Life', start: 40, character: 'Hero', battlefield: false },
  mtg: { label: 'Magic: The Gathering', counter: 'Life', start: 20, character: null, battlefield: false },
  'duel-masters': { label: 'Duel Masters', counter: 'Shield', start: 5, character: null, battlefield: false },
} as const;

export type GameId = keyof typeof GAMES;
export const GAME_IDS = Object.keys(GAMES) as GameId[];
export const isGame = (v: unknown): v is GameId => typeof v === 'string' && Object.hasOwn(GAMES, v);

export type Side = 0 | 1;
export type Pair<T> = [T, T];

export interface CardRef { id: string; name: string; image: string | null; cutout?: string | null; credit?: string }

export interface Board {
  scores: Pair<number>;
  /** Life/shield awal; untuk Riftbound selalu 0. */
  start: number;
  characters: Pair<CardRef | null>;
  battlefields: Pair<CardRef | null>;
}

export interface MatchState {
  game: GameId;
  names: Pair<string>;
  eventName: string;
  roundLabel: string;
  gameWins: Pair<number>;
  roundWins: Pair<number>;
  /** Jumlah game yang harus dimenangkan (Bo3 = 2). */
  winsNeeded: number;
  /** Poin kemenangan Riftbound. */
  target: number;
  boards: Record<GameId, Board>;
  spotlight: { card: CardRef | null; visible: boolean };
  logo: string | null;
}

export type Action =
  | { type: 'score'; game: GameId; side: Side; delta: number }
  | { type: 'setScore'; side: Side; value: number }
  | { type: 'setGame'; game: GameId }
  | { type: 'setName'; side: Side; name: string }
  | { type: 'setText'; field: 'eventName' | 'roundLabel'; value: string }
  | { type: 'setNumber'; field: 'winsNeeded' | 'target' | 'start'; value: number }
  | { type: 'setWins'; field: 'gameWins' | 'roundWins'; side: Side; value: number }
  | { type: 'setCard'; slot: 'characters' | 'battlefields'; side: Side; card: CardRef | null }
  | { type: 'winGame'; side: Side }
  | { type: 'winRound'; side: Side }
  | { type: 'resetScores' }
  | { type: 'newMatch' }
  | { type: 'swapSides' }
  | { type: 'spotlight'; card: CardRef | null }
  | { type: 'spotlightVisible'; visible: boolean }
  | { type: 'setLogo'; url: string | null };

const MAX_SCORE = 999;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isSide = (v: unknown): v is Side => v === 0 || v === 1;
const text = (v: unknown, max = 40) => (typeof v === 'string' ? v.slice(0, max) : null);

function newBoard(game: GameId): Board {
  const { start } = GAMES[game];
  return { scores: [start, start], start, characters: [null, null], battlefields: [null, null] };
}

export function initialState(): MatchState {
  return {
    game: 'riftbound',
    names: ['Pemain 1', 'Pemain 2'],
    eventName: '',
    roundLabel: 'Ronde 1',
    gameWins: [0, 0],
    roundWins: [0, 0],
    winsNeeded: 2,
    target: 8,
    boards: Object.fromEntries(GAME_IDS.map((g) => [g, newBoard(g)])) as Record<GameId, Board>,
    spotlight: { card: null, visible: false },
    logo: null,
  };
}

const put = <T>(pair: Pair<T>, side: Side, value: T): Pair<T> => (side === 0 ? [value, pair[1]] : [pair[0], value]);
const flip = <T>([a, b]: Pair<T>): Pair<T> => [b, a];

/** Gambar hanya boleh menunjuk ke file yang dilayani server ini. */
const localUrl = (v: unknown) => (typeof v === 'string' && /^\/img\/[\w\-./%*]+(\?v=\d+)?$/.test(v) && !v.includes('..') ? v : null);

function cleanCard(v: unknown): CardRef | null {
  if (!v || typeof v !== 'object') return null;
  const c = v as Record<string, unknown>;
  const id = text(c.id, 80);
  const name = text(c.name, 120);
  if (!id || !name) return null;
  return { id, name, image: localUrl(c.image), cutout: localUrl(c.cutout), credit: text(c.credit, 120) ?? undefined };
}

/** Mengembalikan state baru, atau state yang sama bila aksi tidak valid / tidak mengubah apa pun. */
export function reduce(s: MatchState, a: Action): MatchState {
  const board = s.boards[s.game];
  const withBoard = (patch: Partial<Board>): MatchState => ({ ...s, boards: { ...s.boards, [s.game]: { ...board, ...patch } } });
  const fresh = (): Pair<number> => [board.start, board.start];

  switch (a.type) {
    case 'score': {
      // Halaman skor untuk game yang tidak aktif tidak boleh mengubah overlay.
      if (a.game !== s.game || !isSide(a.side) || !isInt(a.delta) || Math.abs(a.delta) > 50) return s;
      const value = clamp(board.scores[a.side] + a.delta, 0, MAX_SCORE);
      return value === board.scores[a.side] ? s : withBoard({ scores: put(board.scores, a.side, value) });
    }
    case 'setScore':
      if (!isSide(a.side) || !isInt(a.value)) return s;
      return withBoard({ scores: put(board.scores, a.side, clamp(a.value, 0, MAX_SCORE)) });
    case 'setGame':
      return !isGame(a.game) || a.game === s.game
        ? s
        : { ...s, game: a.game, gameWins: [0, 0], spotlight: { card: null, visible: false } };
    case 'setName': {
      const name = text(a.name);
      return !isSide(a.side) || name === null ? s : { ...s, names: put(s.names, a.side, name) };
    }
    case 'setText': {
      const value = text(a.value, 60);
      return value === null || !['eventName', 'roundLabel'].includes(a.field) ? s : { ...s, [a.field]: value };
    }
    case 'setNumber':
      if (!isInt(a.value)) return s;
      if (a.field === 'winsNeeded') return { ...s, winsNeeded: clamp(a.value, 1, 5) };
      if (a.field === 'target') return { ...s, target: clamp(a.value, 1, 99) };
      if (a.field === 'start' && s.game !== 'riftbound') return withBoard({ start: clamp(a.value, 1, MAX_SCORE) });
      return s;
    case 'setWins':
      if (!isSide(a.side) || !isInt(a.value)) return s;
      if (a.field === 'gameWins') return { ...s, gameWins: put(s.gameWins, a.side, clamp(a.value, 0, s.winsNeeded)) };
      if (a.field === 'roundWins') return { ...s, roundWins: put(s.roundWins, a.side, clamp(a.value, 0, 99)) };
      return s;
    case 'setCard':
      if (!isSide(a.side) || !['characters', 'battlefields'].includes(a.slot)) return s;
      return withBoard({ [a.slot]: put(board[a.slot], a.side, cleanCard(a.card)) });
    case 'winGame':
      if (!isSide(a.side)) return s;
      return { ...withBoard({ scores: fresh() }), gameWins: put(s.gameWins, a.side, clamp(s.gameWins[a.side] + 1, 0, s.winsNeeded)) };
    case 'winRound':
      if (!isSide(a.side)) return s;
      return { ...withBoard({ scores: fresh() }), gameWins: [0, 0], roundWins: put(s.roundWins, a.side, clamp(s.roundWins[a.side] + 1, 0, 99)) };
    case 'resetScores':
      return withBoard({ scores: fresh() });
    case 'newMatch':
      return {
        ...withBoard({ scores: fresh(), characters: [null, null], battlefields: [null, null] }),
        names: ['Pemain 1', 'Pemain 2'], gameWins: [0, 0], roundWins: [0, 0], spotlight: { card: null, visible: false },
      };
    case 'swapSides':
      return {
        ...withBoard({ scores: flip(board.scores), characters: flip(board.characters), battlefields: flip(board.battlefields) }),
        names: flip(s.names), gameWins: flip(s.gameWins), roundWins: flip(s.roundWins),
      };
    case 'spotlight': {
      const card = cleanCard(a.card);
      return { ...s, spotlight: { card, visible: card !== null } };
    }
    case 'spotlightVisible':
      return { ...s, spotlight: { ...s.spotlight, visible: a.visible === true && s.spotlight.card !== null } };
    case 'setLogo':
      return { ...s, logo: localUrl(a.url) };
    default:
      return s;
  }
}

export type ClientMessage = { type: 'auth'; pin: string } | { type: 'undo' } | { type: 'action'; action: Action };
export type ServerMessage =
  | { type: 'state'; state: MatchState; canUndo: boolean }
  | { type: 'auth'; ok: boolean; message?: string }
  | { type: 'error'; message: string }
  | { type: 'heartbeat' };
