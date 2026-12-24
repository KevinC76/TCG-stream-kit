/** Colour filters for the card gallery: domain, pitch, mana and civilization. */
import type { GameId } from './game.ts';

export interface Color {
  id: string;
  label: string;
  /** Fallback colour when the logo has not been downloaded. */
  hex: string;
  /** Cannot be combined with other choices, such as pitch and colourless cards. */
  alone?: boolean;
  /** Flesh and Blood: number of pitch dots. */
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
    { id: 'colorless', label: 'Colourless', hex: '#8a929e', alone: true },
  ],
  fab: [
    { id: 'red', label: 'Red', hex: '#d8323a', alone: true, pitch: 1 },
    { id: 'yellow', label: 'Yellow', hex: '#e6b422', alone: true, pitch: 2 },
    { id: 'blue', label: 'Blue', hex: '#2f7fd0', alone: true, pitch: 3 },
    { id: 'colorless', label: 'No pitch', hex: '#8a929e', alone: true },
  ],
  mtg: [
    { id: 'w', label: 'White', hex: '#f3ecd0' },
    { id: 'u', label: 'Blue', hex: '#7fb8dd' },
    { id: 'b', label: 'Black', hex: '#a69f9d' },
    { id: 'r', label: 'Red', hex: '#e58a70' },
    { id: 'g', label: 'Green', hex: '#8fc3a0' },
    { id: 'c', label: 'Colourless', hex: '#ccc5c0', alone: true },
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

/** Several colours mean the card must have all of them. */
export function toggleColor(game: GameId, selected: string[], id: string): string[] {
  if (selected.includes(id)) return selected.filter((c) => c !== id);
  const alone = (c: string) => COLORS[game].find((x) => x.id === c)?.alone;
  return alone(id) ? [id] : [...selected.filter((c) => !alone(c)), id];
}

export const parseColors = (game: GameId, raw: unknown): string[] =>
  typeof raw === 'string' ? COLORS[game].map((c) => c.id).filter((id) => raw.split(',').includes(id)) : [];
