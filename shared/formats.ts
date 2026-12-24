/** Daftar format tiap game. Angka hanyalah nilai awal; operator bisa mengubah semuanya. */
import type { GameId } from './game.ts';

export interface Format {
  id: string;
  label: string;
  /** Jumlah pemain di meja. */
  players: 2 | 3 | 4;
  /** Dua tim berisi dua pemain dengan skor bersama. */
  team?: boolean;
  /** Life atau shield awal. Riftbound memakai `target`. */
  start: number;
  target?: number;
  /** Game yang harus dimenangkan: 1 = Bo1, 2 = Bo3. */
  wins: number;
  /** Kartu utama pemain: legend, hero, commander, atau partner. */
  character?: string;
}

const rb = (id: string, label: string, players: 2 | 3 | 4, target: number, wins: number, team = false): Format =>
  ({ id, label, players, team, start: 0, target, wins, character: 'Legend' });
const fab = (id: string, label: string, start: number, players: 2 | 4 = 2): Format => ({ id, label, players, start, wins: 1, character: 'Hero' });
const mtg = (id: string, label: string, start = 20, wins = 2, players: 2 | 4 = 2, character?: string): Format => ({ id, label, players, start, wins, character });
const dm = (id: string, label: string): Format => ({ id, label, players: 2, start: 5, wins: 1 });

export const FORMATS: Record<GameId, Format[]> = {
  riftbound: [
    rb('match', '1v1 Match (Bo3)', 2, 8, 2),
    rb('duel', '1v1 Duel (Bo1)', 2, 8, 1),
    rb('sealed', 'Sealed', 2, 8, 2),
    rb('draft', 'Draft', 2, 8, 2),
    rb('2v2', '2v2 Magma Chamber', 4, 11, 1, true),
    rb('skirmish', 'Skirmish (3 pemain)', 3, 8, 1),
    rb('war', 'War (4 pemain)', 4, 8, 1),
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
    mtg('brawl-multi', 'Brawl (ramai)', 30, 1, 4, 'Commander'),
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
