/** Single-elimination top cut for 2 to 32 players. Only the winners are stored; every match follows from them. */

export const MIN_CUT = 2;
export const MAX_CUT = 32;

/** The place in the list is the seed: the first entrant is seed 1. */
export interface Entrant { name: string; deck: string }

export interface Bracket {
  entrants: Entrant[];
  /** [round][match]: which side won, or null. */
  winners: (0 | 1 | null)[][];
  /** The match that was sent to the table last. */
  onTable: { round: number; match: number } | null;
  /** Above 16 players one half is shown at a time. auto = they take turns. */
  half: 'auto' | 'top' | 'bottom';
}

export type BracketAction =
  /** Starts a new bracket; earlier results are cleared. */
  | { type: 'bracketStart'; entrants: Entrant[] }
  /** Corrects a name or deck and keeps the results. */
  | { type: 'bracketEntrant'; seed: number; field: keyof Entrant; value: string }
  | { type: 'bracketWin'; round: number; match: number; side: 0 | 1 | null }
  /** Puts both names and the round on the scoreboard, with a fresh score. Two-player formats only. */
  | { type: 'bracketTable'; round: number; match: number }
  | { type: 'bracketHalf'; half: Bracket['half'] }
  | { type: 'bracketClear' };

/** Seeds, counted from 1; null = not known yet, or no opponent in a bye. */
export interface BracketMatch { seeds: [number | null, number | null]; winner: number | null; bye: boolean }

export const bracketSize = (players: number) => 2 ** Math.ceil(Math.log2(Math.max(MIN_CUT, players)));

/** First-round order, so seeds 1 and 2 can only meet in the final: 1 8 4 5 3 6 2 7. */
export function seedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) order = order.flatMap((seed, i) => { const other = order.length * 2 + 1 - seed; return i % 2 ? [other, seed] : [seed, other]; });
  // The better seed of each pair comes first.
  return order.flatMap((_, i) => (i % 2 ? [] : [Math.min(order[i], order[i + 1]), Math.max(order[i], order[i + 1])]));
}

const emptyWinners = (size: number): Bracket['winners'] => Array.from({ length: Math.log2(size) }, (_, r) => Array(size / 2 ** (r + 1)).fill(null));

/** Every round from first to final. Seeds without an opponent go through by themselves. */
export function bracketRounds(b: Bracket): BracketMatch[][] {
  const n = b.entrants.length;
  const order = seedOrder(bracketSize(n)).map((seed) => (seed <= n ? seed : null));
  const rounds: BracketMatch[][] = [];
  for (let r = 0; r < b.winners.length; r++) {
    rounds.push(b.winners[r].map((won, m) => {
      const seeds: BracketMatch['seeds'] = r === 0 ? [order[m * 2], order[m * 2 + 1]] : [rounds[r - 1][m * 2].winner, rounds[r - 1][m * 2 + 1].winner];
      const bye = r === 0 && seeds.includes(null);
      return { seeds, bye, winner: bye ? seeds[0] ?? seeds[1] : won === null ? null : seeds[won] };
    }));
  }
  return rounds;
}

/** Name of a round by the number of players still in it. */
export const roundName = (players: number) => ({ 2: 'Final', 4: 'Semifinals', 8: 'Quarterfinals' })[players] ?? `Round of ${players}`;

/** Later results that would be lost when this match gets another winner. */
export function bracketAffected(b: Bracket, round: number, match: number): number {
  let lost = 0;
  for (let r = round + 1, m = match >> 1; r < b.winners.length; r++, m >>= 1) if (b.winners[r][m] !== null) lost++;
  return lost;
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const cleanEntrants = (list: unknown): Entrant[] | null => {
  if (!Array.isArray(list) || list.length < MIN_CUT || list.length > MAX_CUT) return null;
  const clean = list.map((e) => ({ name: text(e?.name, 40), deck: text(e?.deck, 60) }));
  return clean.every((e) => e.name) ? clean : null;
};

const matchAt = (b: Bracket, round: unknown, match: unknown) => (Number.isInteger(round) && Number.isInteger(match) ? bracketRounds(b)[round as number]?.[match as number] : undefined);

/** 'bracketTable' only marks the match here; the scoreboard itself changes in game.ts. */
export function reduceBracket(b: Bracket | null, a: BracketAction): Bracket | null {
  if (a.type === 'bracketStart') {
    const entrants = cleanEntrants(a.entrants);
    return entrants ? { entrants, winners: emptyWinners(bracketSize(entrants.length)), onTable: null, half: 'auto' } : b;
  }
  if (!b) return b;
  switch (a.type) {
    case 'bracketClear': return null;
    case 'bracketHalf': return ['auto', 'top', 'bottom'].includes(a.half) && a.half !== b.half ? { ...b, half: a.half } : b;
    case 'bracketEntrant': {
      if (!b.entrants[a.seed - 1] || (a.field !== 'name' && a.field !== 'deck')) return b;
      const value = text(a.value, a.field === 'name' ? 40 : 60);
      if (a.field === 'name' && !value) return b;
      return { ...b, entrants: b.entrants.map((e, i) => (i === a.seed - 1 ? { ...e, [a.field]: value } : e)) };
    }
    case 'bracketWin': {
      const m = matchAt(b, a.round, a.match);
      if (!m || m.bye || ![0, 1, null].includes(a.side) || m.seeds.includes(null)) return b;
      if (b.winners[a.round][a.match] === a.side) return b;
      // Whoever moved on changed, so the later matches on this path are open again.
      const winners = b.winners.map((round, r) => round.map((won, i) => (r === a.round && i === a.match ? a.side : r > a.round && i === a.match >> (r - a.round) ? null : won)));
      return { ...b, winners };
    }
    case 'bracketTable': {
      const m = matchAt(b, a.round, a.match);
      return m && !m.seeds.includes(null) ? { ...b, onTable: { round: a.round, match: a.match } } : b;
    }
    default: return b;
  }
}

export function restoreBracket(saved: any): Bracket | null {
  const entrants = cleanEntrants(saved?.entrants);
  if (!entrants) return null;
  const winners = emptyWinners(bracketSize(entrants.length)).map((round, r) => round.map((_, m) => { const w = saved.winners?.[r]?.[m]; return w === 0 || w === 1 ? w : null; }));
  const t = saved.onTable;
  return { entrants, winners, onTable: winners[t?.round]?.[t?.match] !== undefined ? { round: t.round, match: t.match } : null, half: ['top', 'bottom'].includes(saved.half) ? saved.half : 'auto' };
}
