/** The decks of a tournament. Only the totals are kept: names of players never leave the operator's browser. */
import type { GameId } from './game.ts';

export interface DeckRow {
  name: string;
  count: number;
  /** Picture of the hero, legend or Leader, when the name matches a card. */
  image: string | null;
  /** Lorcana: the inks, as ids of shared/colors.ts. */
  colors: string[];
}
export interface Metagame { game: GameId; /** Largest first. */ rows: DeckRow[]; total: number }
export type MetagameAction = { type: 'metagame'; game: GameId; rows: DeckRow[] } | { type: 'metagameClear' };

export const MAX_DECKS = 80;
/** Rows on stream; the rest becomes "Other". */
export const CHART_ROWS = 10;

/** What a deck is called in each game, for column headings and texts. */
export const DECK_WORD: Record<GameId, string> = {
  riftbound: 'Legend', fab: 'Hero', 'one-piece': 'Leader', lorcana: 'Inks',
  mtg: 'Deck', 'duel-masters': 'Deck', pokemon: 'Deck', gundam: 'Deck', 'hero-rush': 'Deck', yugioh: 'Deck',
};
/** Games where the name is a card, so it can be shown with its picture. */
export const DECK_IS_CARD: GameId[] = ['riftbound', 'fab', 'one-piece'];

export const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** `localUrl` only lets through pictures of this server. */
export function cleanMetagame(game: GameId, rows: unknown, localUrl: (u: unknown) => string | null): Metagame | null {
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_DECKS) return null;
  const clean = rows.map((r) => ({
    name: text(r?.name, 60), count: r?.count, image: localUrl(r?.image),
    colors: Array.isArray(r?.colors) ? r.colors.filter((c: unknown) => typeof c === 'string' && /^[a-z]{1,12}$/.test(c)).slice(0, 2) : [],
  }));
  if (!clean.every((r) => r.name && Number.isInteger(r.count) && r.count > 0 && r.count <= 100_000)) return null;
  clean.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return { game, rows: clean, total: clean.reduce((sum, r) => sum + r.count, 0) };
}

/** The rows on stream, with the small decks together as "Other". One small deck keeps its own name. */
export function chartRows(m: Metagame, limit = CHART_ROWS): { rows: DeckRow[]; other: number } {
  if (m.rows.length <= limit + 1) return { rows: m.rows, other: 0 };
  return { rows: m.rows.slice(0, limit), other: m.rows.slice(limit).reduce((sum, r) => sum + r.count, 0) };
}

/** Whole percent from 10%, one decimal below that. */
export const share = (count: number, total: number) => { const p = (count / total) * 100; return `${p >= 9.95 ? Math.round(p) : Number(p.toFixed(1))}%`; };
