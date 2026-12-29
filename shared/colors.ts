/** Colour filters for the card gallery: domain, pitch, mana, civilization, energy type and card colour. */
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
  pokemon: [
    { id: 'grass', label: 'Grass', hex: '#63bc5a' },
    { id: 'fire', label: 'Fire', hex: '#ff9d55' },
    { id: 'water', label: 'Water', hex: '#5090d6' },
    { id: 'lightning', label: 'Lightning', hex: '#f4d23c' },
    { id: 'psychic', label: 'Psychic', hex: '#fa7179' },
    { id: 'fighting', label: 'Fighting', hex: '#ce416b' },
    { id: 'darkness', label: 'Darkness', hex: '#5a5465' },
    { id: 'metal', label: 'Metal', hex: '#5a8ea2' },
    { id: 'dragon', label: 'Dragon', hex: '#0b6dc3' },
    { id: 'fairy', label: 'Fairy', hex: '#ec8fe6' },
    { id: 'colorless', label: 'Colourless', hex: '#919aa2', alone: true },
    { id: 'trainer', label: 'Trainer & Energy', hex: '#e8e3d6', alone: true },
  ],
  'one-piece': [
    { id: 'red', label: 'Red', hex: '#d8323a' },
    { id: 'green', label: 'Green', hex: '#2f9b62' },
    { id: 'blue', label: 'Blue', hex: '#2f7fd0' },
    { id: 'purple', label: 'Purple', hex: '#8a4aa8' },
    { id: 'black', label: 'Black', hex: '#4a4f59' },
    { id: 'yellow', label: 'Yellow', hex: '#e6c422' },
  ],
  gundam: [
    { id: 'blue', label: 'Blue', hex: '#2f7fd0' },
    { id: 'green', label: 'Green', hex: '#2f9b62' },
    { id: 'red', label: 'Red', hex: '#d8323a' },
    { id: 'white', label: 'White', hex: '#eceff3' },
    { id: 'purple', label: 'Purple', hex: '#8a4aa8' },
    { id: 'colorless', label: 'No colour', hex: '#8a929e', alone: true },
  ],
  'hero-rush': [
    { id: 'red', label: 'Red', hex: '#d8323a' },
    { id: 'yellow', label: 'Yellow', hex: '#e6c422' },
    { id: 'blue', label: 'Blue', hex: '#2f7fd0' },
    { id: 'green', label: 'Green', hex: '#2f9b62' },
    { id: 'orange', label: 'Orange', hex: '#e07b2c' },
    { id: 'purple', label: 'Purple', hex: '#8a4aa8' },
  ],
  lorcana: [
    { id: 'amber', label: 'Amber', hex: '#f4b223' },
    { id: 'amethyst', label: 'Amethyst', hex: '#81377b' },
    { id: 'emerald', label: 'Emerald', hex: '#2f8b3f' },
    { id: 'ruby', label: 'Ruby', hex: '#d3082f' },
    { id: 'sapphire', label: 'Sapphire', hex: '#1c89c8' },
    { id: 'steel', label: 'Steel', hex: '#9fa8b4' },
  ],
  yugioh: [
    { id: 'dark', label: 'DARK', hex: '#6b4a86' },
    { id: 'light', label: 'LIGHT', hex: '#e9d24a' },
    { id: 'earth', label: 'EARTH', hex: '#8a6b45' },
    { id: 'water', label: 'WATER', hex: '#2f86d0' },
    { id: 'fire', label: 'FIRE', hex: '#d23c2c' },
    { id: 'wind', label: 'WIND', hex: '#3f9b57' },
    { id: 'divine', label: 'DIVINE', hex: '#cda32c' },
    { id: 'spell', label: 'Spell', hex: '#1d9e8a', alone: true },
    { id: 'trap', label: 'Trap', hex: '#bc5a84', alone: true },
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
