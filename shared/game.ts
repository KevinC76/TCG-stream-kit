/** Match state and the rules for changing it. Shared by the server, web and tests. */
import { FORMATS, findFormat, formatOf, type Format } from './formats.ts';
import { bracketRounds, bracketSize, reduceBracket, restoreBracket, roundName, type Bracket, type BracketAction } from './bracket.ts';
import { cleanMetagame, type Metagame, type MetagameAction } from './metagame.ts';
import { newScenes, reduceScenes, restoreScenes, type ObsStatus, type SceneAction, type Scenes } from './scenes.ts';
import { newTimer, reduceTimer, restoreTimer, timerFor, type Timer, type TimerAction } from './timer.ts';

/** target = the score counts up to a number that wins the game. hold = holding + or − changes the score by 5. note = explains the number on the overlay. */
export const GAMES = {
  riftbound: { label: 'Riftbound', counter: 'Points', battlefield: true, target: true, ko: false, hold: false, note: 'points' },
  fab: { label: 'Flesh and Blood', counter: 'Life', battlefield: false, target: false, ko: true, hold: true, note: '' },
  mtg: { label: 'Magic: The Gathering', counter: 'Life', battlefield: false, target: false, ko: true, hold: true, note: '' },
  // 0 shields does not mean a loss yet, so the player is not marked as out.
  'duel-masters': { label: 'Duel Masters', counter: 'Shield', battlefield: false, target: false, ko: false, hold: false, note: '' },
  // Prizes count down: taking the last one wins the game.
  pokemon: { label: 'Pokémon', counter: 'Prizes', battlefield: false, target: false, ko: false, hold: false, note: 'prizes left' },
  // As in Duel Masters, 0 is not a loss yet in One Piece and Gundam.
  'one-piece': { label: 'One Piece', counter: 'Life', battlefield: false, target: false, ko: false, hold: false, note: 'life left' },
  gundam: { label: 'Gundam', counter: 'Shields', battlefield: false, target: false, ko: false, hold: false, note: 'shields left' },
  // Rush Points count up; an empty deck also ends the game, which the operator records with Win game.
  'hero-rush': { label: 'Marvel Hero Rush', counter: 'Rush Points', battlefield: false, target: true, ko: false, hold: false, note: 'Rush Points' },
  lorcana: { label: 'Disney Lorcana', counter: 'Lore', battlefield: false, target: true, ko: false, hold: false, note: 'lore' },
  yugioh: { label: 'Yu-Gi-Oh!', counter: 'Life Points', battlefield: false, target: false, ko: false, hold: false, note: '' },
} as const;

/** Games with scores in the thousands: phones and the operator type an amount instead of tapping + and −. */
export const isBigScore = (game: GameId) => game === 'yugioh';
export const maxScore = (game: GameId) => (isBigScore(game) ? 99_999 : 999);
/** Largest change one tap or typed amount may make. */
const maxDelta = (game: GameId) => (isBigScore(game) ? 99_999 : 50);

export type GameId = keyof typeof GAMES;
export const GAME_IDS = Object.keys(GAMES) as GameId[];
export const isGame = (v: unknown): v is GameId => typeof v === 'string' && Object.prototype.hasOwnProperty.call(GAMES, v);

export const MAX_SEATS = 4;
/** Every Riftbound player brings three battlefields. */
export const FIELDS = 3;
export const MAX_LOGOS = 6;
export interface CardRef { id: string; name: string; image: string | null; cutout?: string | null; credit?: string; /** One Piece Leaders decide the starting life. */ life?: number }

/**
 * A "seat" is a player's chair (0–3). A "side" is whoever owns a score: one player,
 * or one team of two seats. All arrays are always MAX_SEATS long.
 */
export interface Board {
  format: string;
  players: number;
  scores: number[];
  /** Starting life/shields/prizes; 0 in games that count up to a target. */
  start: number;
  /** Points needed to win, in games that count up. */
  target: number;
  /** Number of games needed to win (Bo3 = 2). */
  winsNeeded: number;
  characters: (CardRef | null)[];
  /** Per seat, each FIELDS long. */
  battlefields: (CardRef | null)[][];
}

/** show = face up, back = face down. The spotlight is always on the overlay. */
export type SpotMode = 'show' | 'back';
/** One-click headlines for the waiting screen; any other text can be typed. */
export const WAITING_TITLES = ['Starting soon', 'Next match', 'Be right back', 'Thanks for watching'];

export interface MatchState {
  game: GameId;
  names: string[];
  eventName: string;
  roundLabel: string;
  gameWins: number[];
  roundWins: number[];
  boards: Record<GameId, Board>;
  spotlight: { card: CardRef | null; mode: SpotMode };
  /** Store and sponsor logos, shown below the card. */
  logos: string[];
  /** on = the waiting screen covers the whole overlay. */
  waiting: { on: boolean; title: string };
  /** Not part of Undo: taking back a score must not turn back the clock. */
  timer: Timer;
  /** Layout, casters and backgrounds. */
  scenes: Scenes;
  metagame: Metagame | null;
  bracket: Bracket | null;
}

export type Action =
  /** `from`: only counts while the score is still this, so two phones pressing Half together halve it once. */
  | { type: 'score'; game: GameId; side: number; delta: number; from?: number }
  | { type: 'setScore'; game: GameId; side: number; value: number }
  | { type: 'setGame'; game: GameId }
  | { type: 'setFormat'; format: string }
  | { type: 'setName'; seat: number; name: string }
  | { type: 'setText'; field: 'eventName' | 'roundLabel'; value: string }
  | { type: 'setNumber'; field: 'winsNeeded' | 'target' | 'start' | 'players'; value: number }
  | { type: 'setWins'; field: 'gameWins' | 'roundWins'; side: number; value: number }
  /** Used by the − and + buttons, so two operators pressing at once do not overwrite each other. */
  | { type: 'addWins'; field: 'gameWins' | 'roundWins'; side: number; delta: 1 | -1 }
  /** Updates the image of cards in use after a new upload. */
  | { type: 'refreshCard'; game: GameId; card: CardRef }
  | { type: 'setCard'; slot: 'characters' | 'battlefields'; seat: number; index?: number; card: CardRef | null }
  | { type: 'winGame'; side: number }
  | { type: 'winRound'; side: number }
  | { type: 'resetScores' }
  | { type: 'newMatch' }
  | { type: 'swapSides' }
  | { type: 'spotlight'; card: CardRef | null }
  | { type: 'spotlightMode'; mode: SpotMode }
  | { type: 'waiting'; on?: boolean; title?: string }
  | { type: 'addLogo'; url: string }
  | { type: 'removeLogo'; url: string }
  | TimerAction
  | SceneAction
  | MetagameAction
  | BracketAction;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const isInt = (v: unknown): v is number => Number.isInteger(v);
const text = (v: unknown, max = 40) => (typeof v === 'string' ? v.slice(0, max) : null);
const fill = <T>(value: T): T[] => Array<T>(MAX_SEATS).fill(value);
const put = <T>(list: T[], i: number, value: T): T[] => list.map((v, n) => (n === i ? value : v));
/** Default labels saved by versions that were in Indonesian. */
const english = (v: unknown) => (typeof v === 'string' ? v.replace(/^Pemain (\d)$/, 'Player $1').replace(/^Ronde (\d+)$/, 'Round $1') : v);
const defaultNames = () => ['Player 1', 'Player 2', 'Player 3', 'Player 4'];
const noFields = (): Board['battlefields'] => Array.from({ length: MAX_SEATS }, () => Array(FIELDS).fill(null));
const closed = (): MatchState['spotlight'] => ({ card: null, mode: 'back' });

function newBoard(f: Format): Board {
  return {
    format: f.id, players: f.players, start: f.start, target: f.target ?? 0, winsNeeded: f.wins,
    scores: fill(f.start), characters: fill(null), battlefields: noFields(),
  };
}

/** Starting score per side: from the Leader in One Piece, otherwise the board's own number. */
export function starts(game: GameId, board: Board): number[] {
  const { leaderLife = 0 } = formatOf(game, board.format);
  return board.characters.map((c) => (game === 'one-piece' && c?.life ? Math.max(1, c.life + leaderLife) : board.start));
}

export function initialState(): MatchState {
  return {
    game: 'riftbound',
    names: defaultNames(),
    eventName: '',
    roundLabel: 'Round 1',
    gameWins: fill(0),
    roundWins: fill(0),
    boards: Object.fromEntries(GAME_IDS.map((g) => [g, newBoard(FORMATS[g][0])])) as Record<GameId, Board>,
    spotlight: closed(),
    logos: [],
    waiting: { on: false, title: WAITING_TITLES[0] },
    timer: newTimer(FORMATS.riftbound[0].minutes),
    scenes: newScenes(),
    metagame: null,
    bracket: null,
  };
}

export interface Table { board: Board; format: Format; sides: number; seatsOf: (side: number) => number[]; character: string; battlefield: boolean }

/** Table layout for the active game. */
export function table(s: MatchState): Table {
  const board = s.boards[s.game];
  const format = formatOf(s.game, board.format);
  return {
    board, format,
    sides: format.team ? 2 : board.players,
    seatsOf: (side) => (format.team ? [side * 2, side * 2 + 1] : [side]),
    character: format.character,
    battlefield: GAMES[s.game].battlefield,
  };
}

/** Completes state from an older version or an incomplete file. */
export function restore(saved: any): MatchState {
  const base = initialState();
  if (!isGame(saved?.game)) throw new Error('unknown game');
  const pad = <T>(list: unknown, fallback: T[]): T[] => fallback.map((v, i) => (Array.isArray(list) && list[i] != null ? (list[i] as T) : v));
  const boards = { ...base.boards };
  for (const g of GAME_IDS) {
    const old = saved.boards?.[g];
    if (!old) continue;
    const fresh = newBoard(formatOf(g, old.format));
    const num = (v: unknown, d: number) => (isInt(v) ? v : d);
    boards[g] = {
      format: fresh.format,
      players: clamp(num(old.players, fresh.players), 2, MAX_SEATS),
      start: num(old.start, fresh.start), target: num(old.target, fresh.target), winsNeeded: num(old.winsNeeded, fresh.winsNeeded),
      scores: fresh.scores.map((d, i) => clamp(num(old.scores?.[i], d), 0, maxScore(g))), characters: pad(old.characters, fresh.characters), 
      // Older versions stored one battlefield per player.
      battlefields: fresh.battlefields.map((empty, i) => { const v = old.battlefields?.[i]; return pad(Array.isArray(v) ? v : [v], empty); }),
    };
  }
  const mode = saved.spotlight?.mode;
  return {
    ...base,
    game: saved.game,
    eventName: text(saved.eventName, 60) ?? '', roundLabel: text(english(saved.roundLabel), 60) ?? base.roundLabel,
    // Older versions stored a single logo.
    logos: (Array.isArray(saved.logos) ? saved.logos : [saved.logo]).map(localUrl).filter((u: string | null): u is string => u !== null).slice(0, MAX_LOGOS),
    names: pad(saved.names, base.names).map((n) => english(n) as string), gameWins: pad(saved.gameWins, base.gameWins), roundWins: pad(saved.roundWins, base.roundWins),
    boards,
    spotlight: { card: cleanCard(saved.spotlight?.card), mode: mode === 'show' ? 'show' : 'back' },
    waiting: { on: saved.waiting?.on === true, title: text(saved.waiting?.title, 60) ?? base.waiting.title },
    // An update must not put a clock on a stream that never had one.
    timer: saved.timer ? restoreTimer(saved.timer) : { ...timerFor(base.timer, 0, formatOf(saved.game, boards[saved.game as GameId].format).minutes), enabled: false, byFormat: false },
    scenes: restoreScenes(saved.scenes, localUrl),
    metagame: isGame(saved.metagame?.game) ? cleanMetagame(saved.metagame.game, saved.metagame.rows, localUrl) : null,
    bracket: restoreBracket(saved.bracket),
  };
}

/** Images may only point to files served by this server. */
function localUrl(v: unknown) {
  return typeof v === 'string' && /^\/img\/[\w\-./%*]+(\?v=\d+)?$/.test(v) && !v.includes('..') ? v : null;
}

function cleanCard(v: unknown): CardRef | null {
  if (!v || typeof v !== 'object') return null;
  const c = v as Record<string, unknown>;
  const id = text(c.id, 160);
  const name = text(c.name, 160);
  if (!id || !name) return null;
  return { id, name, image: localUrl(c.image), cutout: localUrl(c.cutout), credit: text(c.credit, 120) ?? undefined, ...(isInt(c.life) && c.life > 0 && c.life < 20 && { life: c.life }) };
}

/** Returns a new state, or the same one if the action is invalid or changes nothing. */
export function reduce(s: MatchState, a: Action, now = Date.now()): MatchState {
  const { board, format, sides } = table(s);
  const seats = board.players;
  const withBoard = (patch: Partial<Board>): MatchState => ({ ...s, boards: { ...s.boards, [s.game]: { ...board, ...patch } } });
  const isSide = (v: unknown): v is number => isInt(v) && v >= 0 && v < sides;
  const isSeat = (v: unknown): v is number => isInt(v) && v >= 0 && v < seats;

  switch (a.type) {
    case 'score': {
      // A score page for an inactive game must not change the overlay.
      if (a.game !== s.game || !isSide(a.side) || !isInt(a.delta) || Math.abs(a.delta) > maxDelta(s.game)) return s;
      if (a.from !== undefined && a.from !== board.scores[a.side]) return s;
      const value = clamp(board.scores[a.side] + a.delta, 0, maxScore(s.game));
      return value === board.scores[a.side] ? s : withBoard({ scores: put(board.scores, a.side, value) });
    }
    case 'setScore':
      if (a.game !== s.game || !isSide(a.side) || !isInt(a.value)) return s;
      return withBoard({ scores: put(board.scores, a.side, clamp(a.value, 0, maxScore(s.game))) });
    case 'setGame':
      return !isGame(a.game) || a.game === s.game ? s : { ...s, game: a.game, gameWins: fill(0), spotlight: closed(), timer: timerFor(s.timer, now, formatOf(a.game, s.boards[a.game].format).minutes) };
    case 'setFormat': {
      const next = findFormat(s.game, a.format);
      if (!next || next.id === board.format) return s;
      // Chosen cards are kept; the score and game wins start over.
      const fresh = { ...newBoard(next), characters: board.characters, battlefields: board.battlefields };
      return { ...withBoard({ ...fresh, scores: starts(s.game, fresh) }), gameWins: fill(0), timer: timerFor(s.timer, now, next.minutes) };
    }
    case 'setName': {
      const name = text(a.name);
      return !isSeat(a.seat) || name === null ? s : { ...s, names: put(s.names, a.seat, name) };
    }
    case 'setText': {
      const value = text(a.value, 60);
      return value === null || !['eventName', 'roundLabel'].includes(a.field) ? s : { ...s, [a.field]: value };
    }
    case 'setNumber':
      if (!isInt(a.value)) return s;
      if (a.field === 'winsNeeded') {
        const winsNeeded = clamp(a.value, 1, 5);
        return { ...withBoard({ winsNeeded }), gameWins: s.gameWins.map((n) => Math.min(n, winsNeeded)) };
      }
      if (a.field === 'target') return withBoard({ target: clamp(a.value, 1, 99) });
      if (a.field === 'players' && !format.team) return withBoard({ players: clamp(a.value, 2, MAX_SEATS) });
      if (a.field === 'start' && !GAMES[s.game].target) return withBoard({ start: clamp(a.value, 1, maxScore(s.game)) });
      return s;
    case 'setWins':
      if (!isSide(a.side) || !isInt(a.value)) return s;
      if (a.field === 'gameWins') return { ...s, gameWins: put(s.gameWins, a.side, clamp(a.value, 0, board.winsNeeded)) };
      if (a.field === 'roundWins') return { ...s, roundWins: put(s.roundWins, a.side, clamp(a.value, 0, 99)) };
      return s;
    case 'addWins':
      if (!['gameWins', 'roundWins'].includes(a.field) || !isSide(a.side) || Math.abs(a.delta) !== 1) return s;
      return reduce(s, { type: 'setWins', field: a.field, side: a.side, value: s[a.field][a.side] + a.delta });
    case 'refreshCard': {
      const card = cleanCard(a.card);
      if (!card || !isGame(a.game)) return s;
      const swap = (c: CardRef | null) => (c?.id === card.id ? card : c);
      const b = s.boards[a.game];
      const used = [...b.characters, ...b.battlefields.flat(), a.game === s.game ? s.spotlight.card : null].some((c) => c?.id === card.id);
      if (!used) return s;
      return {
        ...s,
        boards: { ...s.boards, [a.game]: { ...b, characters: b.characters.map(swap), battlefields: b.battlefields.map((f) => f.map(swap)) } },
        spotlight: a.game === s.game ? { ...s.spotlight, card: swap(s.spotlight.card) } : s.spotlight,
      };
    }
    case 'setCard':
      if (!isSeat(a.seat) || !['characters', 'battlefields'].includes(a.slot)) return s;
      if (a.slot === 'characters') {
        const next = { ...board, characters: put(board.characters, a.seat, cleanCard(a.card)) };
        // A new Leader brings their own life, but only while this player has not lost or gained any.
        const [from, to] = [starts(s.game, board), starts(s.game, next)];
        return withBoard({ ...next, scores: board.scores.map((n, i) => (i === a.seat && !format.team && n === from[i] ? to[i] : n)) });
      }
      if (!isInt(a.index) || a.index < 0 || a.index >= FIELDS) return s;
      return withBoard({ battlefields: put(board.battlefields, a.seat, put(board.battlefields[a.seat], a.index, cleanCard(a.card))) });
    case 'winGame':
      if (!isSide(a.side)) return s;
      return { ...withBoard({ scores: starts(s.game, board) }), gameWins: put(s.gameWins, a.side, clamp(s.gameWins[a.side] + 1, 0, board.winsNeeded)) };
    case 'winRound':
      if (!isSide(a.side)) return s;
      return { ...withBoard({ scores: starts(s.game, board) }), gameWins: fill(0), roundWins: put(s.roundWins, a.side, clamp(s.roundWins[a.side] + 1, 0, 99)) };
    case 'resetScores':
      return withBoard({ scores: starts(s.game, board) });
    case 'newMatch':
      return {
        ...withBoard({ scores: fill(board.start), characters: fill(null), battlefields: noFields() }),
        names: defaultNames(), gameWins: fill(0), roundWins: fill(0), spotlight: closed(),
      };
    case 'swapSides': {
      if (sides !== 2) return s;
      const swap = <T>([w, x, y, z]: T[]): T[] => [x, w, y, z];
      const swapSeats = <T>(l: T[]): T[] => (format.team ? [l[2], l[3], l[0], l[1]] : swap(l));
      return {
        ...withBoard({ scores: swap(board.scores), characters: swapSeats(board.characters), battlefields: swapSeats(board.battlefields) }),
        names: swapSeats(s.names), gameWins: swap(s.gameWins), roundWins: swap(s.roundWins),
      };
    }
    case 'spotlight': {
      const card = cleanCard(a.card);
      return { ...s, spotlight: { card, mode: card ? 'show' : 'back' } };
    }
    case 'spotlightMode':
      if (!['show', 'back'].includes(a.mode) || (a.mode === 'show' && !s.spotlight.card)) return s;
      return { ...s, spotlight: { ...s.spotlight, mode: a.mode } };
    case 'waiting': {
      const { on = s.waiting.on } = a;
      const title = a.title === undefined ? s.waiting.title : text(a.title, 60);
      return typeof on !== 'boolean' || title === null ? s : { ...s, waiting: { on, title } };
    }
    case 'addLogo': {
      const url = localUrl(a.url);
      return !url || s.logos.includes(url) || s.logos.length >= MAX_LOGOS ? s : { ...s, logos: [...s.logos, url] };
    }
    case 'removeLogo':
      return s.logos.includes(a.url) ? { ...s, logos: s.logos.filter((u) => u !== a.url) } : s;
    case 'pickLayout': case 'applyLayout': case 'show': case 'caster': case 'casterCameras': case 'background': {
      const scenes = reduceScenes(s.scenes, a, localUrl);
      return scenes === s.scenes ? s : { ...s, scenes };
    }
    case 'metagame': {
      const metagame = isGame(a.game) ? cleanMetagame(a.game, a.rows, localUrl) : null;
      return metagame ? { ...s, metagame } : s;
    }
    case 'metagameClear': return s.metagame ? { ...s, metagame: null } : s;
    case 'bracketTable': {
      const bracket = reduceBracket(s.bracket, a);
      if (!bracket || bracket === s.bracket || seats !== 2) return s;
      const { seeds } = bracketRounds(bracket)[a.round][a.match];
      const [left, right] = seeds.map((seed) => bracket.entrants[seed! - 1].name);
      return {
        ...withBoard({ scores: fill(board.start), characters: fill(null), battlefields: noFields() }),
        bracket, names: [left, right, ...s.names.slice(2)], gameWins: fill(0), roundWins: fill(0), spotlight: closed(),
        roundLabel: roundName(bracketSize(bracket.entrants.length) / 2 ** a.round),
      };
    }
    case 'bracketStart': case 'bracketEntrant': case 'bracketWin': case 'bracketHalf': case 'bracketClear': {
      const bracket = reduceBracket(s.bracket, a);
      return bracket === s.bracket ? s : { ...s, bracket };
    }
    case 'timer': {
      const timer = reduceTimer(s.timer, a, now);
      return timer === s.timer ? s : { ...s, timer };
    }
    default:
      return s;
  }
}

/** A hero video. focus = where the hero stands in it, in percent from the left. */
export interface Motion { file: string; url: string; focus: number }

export type ClientMessage = { type: 'auth'; pin: string } | { type: 'undo' } | { type: 'action'; action: Action };
export type ServerMessage =
  | { type: 'state'; state: MatchState; canUndo: boolean; library: number; build: string; /** Server time in ms, for the timer. */ now: number; /** Hero video per seat for the active game. */ motions: (Motion | null)[] }
  | { type: 'auth'; ok: boolean; message?: string }
  | { type: 'error'; message: string }
  | { type: 'obs'; status: ObsStatus }
  | { type: 'heartbeat'; now: number };
