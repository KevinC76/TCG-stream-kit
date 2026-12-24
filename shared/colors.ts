/** Filter warna galeri kartu: domain, pitch, mana, dan civilization. */
import type { GameId } from './game.ts';

export interface Color {
  id: string;
  label: string;
  /** Warna cadangan bila logo belum terunduh. */
  hex: string;
  /** Tidak bisa digabung dengan pilihan lain, misalnya pitch dan kartu tanpa warna. */
  alone?: boolean;
  /** Flesh and Blood: jumlah titik pitch. */
  pitch?: 1 | 2 | 3;
}

export const COLORS: Record<GameId, Color[]> = {
  riftbound: [
    { id: 'fury', label: 'Fury', hex: '#c8323c' },
    { id: 'calm', label: 'Calm', hex: '#3f9b57' },
    { id: 'mind', label: 'Mind', hex: '#2f7fb8' },
    { id: 'body', label: 'Body', hex: '#dd7a26' },
    { id: 'chaos', label: 'Chaos', hex: '#7a4aa8' },
    { id: 'order', label: 'Order', hex: '#cda32c' },
    { id: 'colorless', label: 'Tanpa warna', hex: '#8a929e', alone: true },
  ],
  fab: [
    { id: 'red', label: 'Merah', hex: '#d8323a', alone: true, pitch: 1 },
    { id: 'yellow', label: 'Kuning', hex: '#e6b422', alone: true, pitch: 2 },
    { id: 'blue', label: 'Biru', hex: '#2f7fd0', alone: true, pitch: 3 },
    { id: 'colorless', label: 'Tanpa pitch', hex: '#8a929e', alone: true },
  ],
  mtg: [
    { id: 'w', label: 'Putih', hex: '#f3ecd0' },
    { id: 'u', label: 'Biru', hex: '#7fb8dd' },
    { id: 'b', label: 'Hitam', hex: '#a69f9d' },
    { id: 'r', label: 'Merah', hex: '#e58a70' },
    { id: 'g', label: 'Hijau', hex: '#8fc3a0' },
    { id: 'c', label: 'Tanpa warna', hex: '#ccc5c0', alone: true },
  ],
  'duel-masters': [
    { id: 'w', label: 'Light', hex: '#e9c93a' },
    { id: 'u', label: 'Water', hex: '#2f86d0' },
    { id: 'b', label: 'Darkness', hex: '#6b4a86' },
    { id: 'r', label: 'Fire', hex: '#d23c2c' },
    { id: 'g', label: 'Nature', hex: '#3f9b4c' },
    { id: 'c', label: 'Zero', hex: '#a7aeb8', alone: true },
  ],
};

/** Beberapa warna berarti kartu harus punya semuanya. */
export function toggleColor(game: GameId, selected: string[], id: string): string[] {
  if (selected.includes(id)) return selected.filter((c) => c !== id);
  const alone = (c: string) => COLORS[game].find((x) => x.id === c)?.alone;
  return alone(id) ? [id] : [...selected.filter((c) => !alone(c)), id];
}

export const parseColors = (game: GameId, raw: unknown): string[] =>
  typeof raw === 'string' ? COLORS[game].map((c) => c.id).filter((id) => raw.split(',').includes(id)) : [];
