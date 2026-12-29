/** Turns the rows of a tournament file into decks with a count, or into the players of a top cut. */
import type { Entrant } from './bracket.ts';
import { COLORS } from './colors.ts';
import type { GameId } from './game.ts';
import { DECK_WORD } from './metagame.ts';
import { MAX_CELLS, readPasted, tooManyCells } from './sheet.ts';

/** Column numbers count from 0. deck2: the second ink column of Lorcana. */
export interface Columns { header: boolean; deck: number | null; deck2: number | null; count: number | null; player: number | null; place: number | null }
/** line = the row number that the spreadsheet shows. */
export interface Skipped { line: number; why: string }
export interface DeckCount { name: string; count: number; colors: string[] }

const MAX_COUNT = 100_000;
/** Above this the wrong column was probably chosen, and comparing every pair would take long. */
const MAX_COMPARE = 300;
const MAX_ALIKE = 50;

const at = (row: string[] | undefined, col: number | null) => (col === null ? '' : (row?.[col] ?? '').replace(/\s+/g, ' ').trim());
const filled = (row: string[]) => row.filter((c) => c.trim()).length;
const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
const words = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// ---------- headings ----------

const set = (s: string) => new Set(s.split(' '));
const INK_WORDS = set('ink inks tinta');
const COLOR_WORDS = set('color colors colour colours warna');
/** In this order: "Jumlah deck" is a count and "Nama deck" is a deck. */
const ROLES = [
  ['count', set('count counts jumlah jml total qty quantity amount banyak copies entries')],
  ['deck', set('deck decks decklist dek hero heroes legend legends legenda leader leaders archetype archetypes arketipe commander ink inks tinta')],
  ['color', COLOR_WORDS],
  ['place', set('place placement placing rank ranking standing standings seed peringkat posisi position pos juara urutan')],
  ['player', set('player players name names nama pemain peserta participant participants pilot pilots username nickname')],
] as const;
const FILLERS = set('name names nama type of the by main used played player players pemain peserta number first second full lengkap');
const NAME_WORDS = set('name names nama');
type Role = (typeof ROLES)[number][0];

/** What a heading stands for. Every word has to be known: "Deck URL" and "Total points" are something else. */
function roleOf(text: string): Role | null {
  // DeckName, and "Ink 1".
  let list = words(text.replace(/([a-z])([A-Z])/g, '$1 $2'));
  if (INK_WORDS.has(list[0]) || COLOR_WORDS.has(list[0])) list = list.filter((w) => !/^[12]$/.test(w));
  if (!list.length || !list.every((w) => FILLERS.has(w) || ROLES.some(([, r]) => r.has(w)))) return null;
  return ROLES.find(([, r]) => list.some((w) => r.has(w)))?.[0] ?? null;
}

/** The row with the most known headings, near the top. One word above a wider table is a title. */
function findHeading(rows: string[][]): number | null {
  const wide = rows.some((r) => filled(r) > 1);
  let best: number | null = null, most = 0;
  rows.slice(0, 30).forEach((row, i) => {
    const known = row.filter((c) => roleOf(c)).length;
    if (known > most && (!wide || filled(row) > 1)) { best = i; most = known; }
  });
  return best;
}

// ---------- cells ----------

const number = (text: string): number | null => {
  if (/^\+?\d{1,9}([.,]0{1,2})?$/.test(text)) return parseInt(text, 10);
  return /^\d{1,3}([.,]\d{3}){1,3}$/.test(text) ? Number(text.replace(/[.,]/g, '')) : null;
};

function readCount(text: string): number | string {
  const n = number(text);
  const shown = `"${text.slice(0, 30)}"`;
  if (!text) return 'No count.';
  if (n === 0) return 'The count is 0.';
  if (n !== null) return n > MAX_COUNT ? `The count ${shown} is too large.` : n;
  if (text.includes('%')) return `${shown} is a percentage. The number of decks is needed.`;
  if (/^[-−–(]\s?\d/.test(text)) return `The count ${shown} is negative.`;
  return /^\d+[.,]\d+$/.test(text) ? `The count ${shown} is not a whole number.` : `The count ${shown} is not a number.`;
}

const isTotal = (row: string[]) => /^(grand |sub ?)?(totals?|jumlah)( (decks?|dek|players?|pemain|peserta))?( \d+)?( (decks?|dek|players?|pemain|peserta))?$/.test(words(row.find((c) => c.trim()) ?? '').join(' '));
const isError = (text: string) => /^#(N\/A|REF!|VALUE!|NAME\?|DIV\/0!|NULL!|NUM!)$/.test(text);

/** ids in the order of shared/colors.ts. pure = the text says nothing but one or two inks. */
function inksOf(text: string): { ids: string[]; pure: boolean } {
  let rest = fold(text);
  const inside = COLORS.lorcana.map((c) => c.id).filter((id) => rest.includes(id));
  for (const id of inside) rest = rest.replaceAll(id, ' ');
  if (inside.length > 0 && inside.length < 3 && words(rest).every((w) => ['and', 'dan', 'mono', 'ink', 'inks'].includes(w))) return { ids: inside, pure: true };
  const list = words(text);
  const ids = inside.filter((id) => list.includes(id));
  return { ids: ids.length > 2 ? [] : ids, pure: false };
}

// ---------- columns ----------

/** The rows below the heading, without titles, total lines and repeated headings. `need`: what a normal row has. */
function body(rows: string[][], columns: Columns, need: (number | null)[]) {
  const cols = need.filter((c) => c !== null);
  const first = rows.findIndex((r) => cols.every((c) => at(r, c)));
  const heading = columns.header ? findHeading(rows) ?? first : -1;
  const lines: { line: number; row: string[] }[] = [];
  const skipped: Skipped[] = [];
  const same = heading >= 0 ? rows[heading].join('\n') : null;
  rows.forEach((row, i) => {
    if (i === heading || !filled(row)) return;
    const title = i < heading || (heading < 0 && cols.length > 1 && i < first && filled(row) === 1);
    const why = title ? 'Title above the table.' : isTotal(row) ? 'Total line.' : row.join('\n') === same ? 'The heading again.' : null;
    if (why) skipped.push({ line: i + 1, why });
    else lines.push({ line: i + 1, row });
  });
  return { lines, skipped };
}

/**
 * A CSV with commas, opened and saved by an Excel that expects semicolons, has every row in one cell.
 * They are only split when that gives a heading with two known words, because names of decks have commas too.
 */
export function unwrap(rows: string[][], budget = { cells: MAX_CELLS }): string[][] {
  if (rows.filter((r) => filled(r) > 1).length > 1) return rows;
  const split: string[][] = [];
  let parts = 0;
  for (const row of rows) {
    const cell = row.find((c) => c.trim());
    const cells = filled(row) === 1 && /[,;\t]/.test(cell!) ? readPasted(cell!).rows[0] ?? row : row;
    // One small cell can hold hundreds of others, so a small file could fill the memory.
    if ((budget.cells -= cells.length) < 0) { if (parts) throw tooManyCells(); return rows; }
    split.push(cells);
    if (filled(cells) > 1 && !parts++ && cells.filter((c) => roleOf(c)).length < 2) return rows;
  }
  return parts && parts >= rows.filter(filled).length * 0.8 ? split : rows;
}

export function guessColumns(game: GameId, rows: string[][]): Columns {
  const heading = findHeading(rows);
  const none: Columns = { header: heading !== null, deck: null, deck2: null, count: null, player: null, place: null };
  const data = rows.slice((heading ?? -1) + 1).filter((r) => filled(r) && !isTotal(r)).slice(0, 200);
  const width = Math.max(0, ...rows.slice(0, 300).map((r) => r.length));
  const all = Array.from({ length: width }, (_, col) => {
    const values = data.map((r) => at(r, col)).filter(Boolean);
    const part = (test: (v: string) => boolean) => values.length > 0 && values.filter(test).length / values.length >= 0.6;
    return {
      col, role: heading === null ? null : roleOf(at(rows[heading], col)), title: words(at(rows[heading ?? -1], col)), size: values.length,
      numeric: part((v) => /^[-−]?\d+([.,]\d+)?\s?%?$/.test(v)), link: part((v) => /^(https?:\/\/|www\.)/i.test(v)),
      ink: game === 'lorcana' && part((v) => inksOf(v).pure), oneInk: game === 'lorcana' && part((v) => { const i = inksOf(v); return i.pure && i.ids.length === 1; }),
      distinct: new Set(values.map(fold)).size,
      /** 1, 2, 3 or 1, 2, 3, 3, 5: places, not counts. */
      ranks: values.length > 2 && number(values[0]) === 1 && values.every((v, i) => { const [a, b] = [number(values[i - 1] ?? '1'), number(v)]; return a !== null && b !== null && b >= a && b <= i + 1; }),
    };
  });
  const is = (role: Role) => all.filter((c) => c.role === role);

  if (heading !== null) {
    const decks = [...is('deck'), ...(game === 'lorcana' ? is('color') : [])].filter((c) => !c.numeric && !c.link).sort((a, b) => a.col - b.col);
    const word = words(DECK_WORD[game])[0];
    const inks = decks.filter((c) => c.ink || c.title.some((w) => INK_WORDS.has(w) || COLOR_WORDS.has(w)));
    let deck = (game === 'lorcana' ? inks[0] : decks.find((c) => c.title.includes(word))) ?? decks.at(0);
    let player = is('player').find((c) => !c.numeric);
    let count = is('count').find((c) => c.numeric || !c.size) ?? [...is('player'), ...is('deck')].find((c) => c.numeric) ?? is('count').at(0);
    // "Nama, Jumlah": the name is the deck. "Pemain, Total" is a list of points, and those names are of people.
    if (!deck && count && player?.title.every((w) => NAME_WORDS.has(w))) { deck = player; player = undefined; }
    // With one row per player a total is something else, such as points. The heading of the names may be unknown,
    // but nearly every name is there once, and a deck that comes back in a list of places is a player's deck.
    const names = all.some((c) => !c.role && !c.numeric && !c.link && c.size > 2 && c.size >= data.length * 0.9 && c.distinct >= c.size * 0.9);
    if (deck && (player || names || (is('place').length && deck.distinct < deck.size))) count = undefined;
    return { ...none, deck: deck?.col ?? null, deck2: game === 'lorcana' && inks.length > 1 ? inks[1].col : null, count: count?.col ?? null, player: player?.col ?? null, place: is('place')[0]?.col ?? null };
  }

  const texts = all.filter((c) => c.size && !c.numeric && !c.link);
  const numbers = all.filter((c) => c.numeric);
  const place = numbers.find((c) => c.ranks)?.col ?? null;
  const inks = texts.filter((c) => c.ink);
  if (inks.length) {
    const pair = inks.filter((c) => c.oneInk);
    const player = texts.find((c) => !c.ink)?.col ?? null;
    return { ...none, deck: (pair.length > 1 ? pair[0] : inks[0]).col, deck2: pair.length > 1 ? pair[1].col : null, player, place, count: player === null ? numbers.find((c) => !c.ranks)?.col ?? null : null };
  }
  if (texts.length < 2) return { ...none, deck: texts[0]?.col ?? null, place, count: numbers.find((c) => !c.ranks)?.col ?? null };
  // Every player is there once, while decks come back.
  const deck = texts.slice(1).reduce((a, b) => (b.distinct < a.distinct ? b : a), texts[0].distinct < texts[1].distinct ? texts[0] : texts[1]);
  const player = texts.filter((c) => c !== deck).reduce((a, b) => (b.distinct > a.distinct ? b : a));
  return { ...none, deck: deck.col, player: player.col, place };
}

// ---------- results ----------

/** Edits needed to turn a into b, with two swapped letters as one edit. */
function distance(a: string, b: string): number {
  let [older, old]: number[][] = [[], Array.from({ length: b.length + 1 }, (_, i) => i)];
  for (let i = 1; i <= a.length; i++) {
    const now = [i];
    for (let j = 1; j <= b.length; j++) {
      now[j] = Math.min(old[j] + 1, now[j - 1] + 1, old[j - 1] + Number(a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) now[j] = Math.min(now[j], older[j - 2] + 1);
    }
    [older, old] = [old, now];
  }
  return old[b.length];
}

function looksAlike(a: string, b: string): boolean {
  const [x, y] = [words(a), words(b)];
  const short = (s: string) => words(s.split(/, | - /)[0]).join('');
  const [p, q] = [x.join(''), y.join('')];
  // "Jinx" and "Jinx, Loose Cannon".
  if (p === q || (short(a) === short(b) && (short(a) === p || short(b) === q))) return true;
  // Another number or another short word (UR, UB) is another deck.
  if (p.replace(/\D/g, '') !== q.replace(/\D/g, '')) return false;
  if (x.length === y.length && x.some((w, i) => w !== y[i] && Math.min(w.length, y[i].length) < 4)) return false;
  const size = Math.min(p.length, q.length);
  const most = size < 5 ? 0 : size < 9 ? 1 : 2;
  return Math.abs(p.length - q.length) <= most && size <= 80 && distance(p, q) <= most;
}

/**
 * Counts the decks. Without a count column every row is one player.
 * alike: names that look like the same deck. They are never merged without the operator.
 */
export function countDecks(game: GameId, rows: string[][], columns: Columns): { decks: DeckCount[]; skipped: Skipped[]; alike: [string, string][] } {
  if (columns.deck === null) return { decks: [], skipped: [], alike: [] };
  const { lines, skipped } = body(rows, columns, [columns.deck, columns.count, columns.player]);
  const found = new Map<string, DeckCount & { pure: boolean; spellings: Map<string, number> }>();
  for (const { line, row } of lines) {
    const parts = [at(row, columns.deck), at(row, columns.deck2)].filter((p) => /[\p{L}\p{N}]/u.test(p));
    let name = parts.join('/');
    if (!name || parts.some(isError)) { skipped.push({ line, why: name ? `The deck is a formula error (${name.slice(0, 30)}).` : 'No deck name.' }); continue; }
    const count = columns.count === null ? 1 : readCount(at(row, columns.count));
    if (typeof count === 'string') { skipped.push({ line, why: count }); continue; }
    const inks = game === 'lorcana' ? inksOf(name) : { ids: [], pure: false };
    if (inks.pure) name = inks.ids.map((id) => COLORS.lorcana.find((c) => c.id === id)!.label).join('/');
    const key = name.toLowerCase().replace(/\s/g, '');
    let deck = found.get(key);
    if (!deck) found.set(key, deck = { name, count: 0, colors: inks.ids, pure: inks.pure, spellings: new Map() });
    deck.count += count;
    deck.spellings.set(name, (deck.spellings.get(name) ?? 0) + count);
  }
  const decks = [...found.values()].map((d) => ({ ...d, name: [...d.spellings].reduce((a, b) => (b[1] > a[1] ? b : a))[0] }));
  decks.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'en'));
  const alike: [string, string][] = [];
  if (decks.length <= MAX_COMPARE) decks.forEach((a, i) => { for (const b of decks.slice(i + 1)) if (alike.length < MAX_ALIKE && !(a.pure && b.pure) && looksAlike(a.name, b.name)) alike.push([a.name, b.name]); });
  return { decks: decks.map(({ name, count, colors }) => ({ name, count, colors })), skipped: skipped.sort((a, b) => a.line - b.line), alike };
}

/** The players, best place first. Without a place column, or for a row without a place, the order of the file counts. */
export function toEntrants(rows: string[][], columns: Columns): { entrants: Entrant[]; skipped: Skipped[] } {
  if (columns.player === null) return { entrants: [], skipped: [] };
  const { lines, skipped } = body(rows, columns, [columns.player, columns.deck]);
  const list: (Entrant & { place: number })[] = [];
  for (const { line, row } of lines) {
    const name = at(row, columns.player);
    if (!name || isError(name)) { skipped.push({ line, why: 'No player name.' }); continue; }
    // "1", "1st", "T8", "Juara 1"
    const place = /\d{1,6}/.exec(at(row, columns.place));
    list.push({ name, deck: [at(row, columns.deck), at(row, columns.deck2)].filter((d) => d && !isError(d)).join('/'), place: place ? Number(place[0]) : Infinity });
  }
  list.sort((a, b) => (a.place === b.place ? 0 : a.place - b.place));
  return { entrants: list.map(({ name, deck }) => ({ name, deck })), skipped: skipped.sort((a, b) => a.line - b.line) };
}
