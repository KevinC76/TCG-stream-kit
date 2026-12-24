/** Formats for each game. The numbers are only starting values; the operator can change them all. */
import type { GameId } from './game.ts';

export interface Format {
  id: string;
  label: string;
  /** Number of players at the table. */
  players: 2 | 3 | 4;
  /** Two teams of two players with a shared score. */
  team?: boolean;
  /** Starting life or shields. Riftbound uses `target`. */
  start: number;
  target?: number;
  /** Games needed to win: 1 = Bo1, 2 = Bo3. */
  wins: number;
  /** The player's main card: legend, hero, commander, partner, or a key card where the format has none. */
  character: string;
}

/** Formats without a commander or hero still let the operator show any card beside the player. */
export const KEY_CARD = 'Key card';

const rb = (id: string, label: string, players: 2 | 3 | 4, target: number, wins: number, team = false): Format =>
  ({ id, label, players, team, start: 0, target, wins, character: 'Legend' });
const fab = (id: string, label: string, start: number, players: 2 | 4 = 2): Format => ({ id, label, players, start, wins: 1, character: 'Hero' });
const mtg = (id: string, label: string, start = 20, wins = 2, players: 2 | 4 = 2, character = KEY_CARD): Format => ({ id, label, players, start, wins, character });
const dm = (id: string, label: string): Format => ({ id, label, players: 2, start: 5, wins: 1, character: KEY_CARD });

export const FORMATS: Record<GameId, Format[]> = {
  riftbound: [
    rb('match', '1v1 Match (Bo3)', 2, 8, 2),
    rb('duel', '1v1 Duel (Bo1)', 2, 8, 1),
    rb('sealed', 'Sealed', 2, 8, 2),
    rb('draft', 'Draft', 2, 8, 2),
    rb('2v2', '2v2 Magma Chamber', 4, 11, 1, true),
    rb('skirmish', 'Skirmish (3 players)', 3, 8, 1),
    rb('war', 'War (4 players)', 4, 8, 1),
  ],
  fab: [
    fab('cc', 'Classic Constructed', 40),
    fab('living-legend', 'Living Legend', 40),
    fab('silver-age', 'Silver Age', 20),
    fab('blitz', 'Blitz', 20),
    fab('commoner', 'Commoner', 20),
    fab('sealed', 'Sealed Deck', 20),
    fab('draft', 'Booster Draft', 20),
    fab('upf', 'Ultimate Pit Fight', 20, 4),
    fab('round-the-table', 'Round the Table', 20, 4),
  ],
  mtg: [
    mtg('standard', 'Standard'),
    mtg('commander', 'Commander / EDH', 40, 1, 4, 'Commander'),
    mtg('draft', 'Booster Draft'),
    mtg('sealed', 'Sealed Deck'),
    mtg('pick-two', 'Pick-Two Draft', 20, 1, 4),
    mtg('pioneer', 'Pioneer'),
    mtg('modern', 'Modern'),
    mtg('legacy', 'Legacy'),
    mtg('vintage', 'Vintage'),
    mtg('pauper', 'Pauper'),
    mtg('commander-1v1', 'Duel Commander (1v1)', 20, 2, 2, 'Commander'),
    mtg('commander-draft', 'Commander Limited', 40, 1, 4, 'Commander'),
    mtg('brawl', 'Brawl (1v1)', 25, 2, 2, 'Commander'),
    mtg('brawl-multi', 'Brawl (multiplayer)', 30, 1, 4, 'Commander'),
    mtg('oathbreaker', 'Oathbreaker', 20, 1, 4, 'Oathbreaker'),
    { ...mtg('2hg', 'Two-Headed Giant', 30, 1, 4), team: true },
    mtg('planechase', 'Planechase', 20, 1, 4),
    mtg('conspiracy', 'Conspiracy', 20, 1, 4),
  ],
  'duel-masters': [
    dm('original', 'Original'),
    dm('advance', 'Advance'),
    dm('2-block', '2 Block'),
    dm('hall-zero', 'Hall of Fame Zero'),
    { id: 'duel-party', label: 'Duel Party (Dueparty)', players: 4, start: 6, wins: 1, character: 'Partner' },
  ],
};

export const findFormat = (game: GameId, id: unknown): Format | undefined => FORMATS[game].find((f) => f.id === id);
export const formatOf = (game: GameId, id: string): Format => findFormat(game, id) ?? FORMATS[game][0];
