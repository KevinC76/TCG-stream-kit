import { useState } from 'react';
import { COLORS, toggleColor, type Color } from '../../shared/colors.ts';
import type { GameId } from '../../shared/game.ts';

const DOTS = { 1: [[12, 12]], 2: [[7.5, 12], [16.5, 12]], 3: [[12, 7], [7, 15.5], [17, 15.5]] } as const;

function Logo({ game, color }: { game: GameId; color: Color }) {
  const [missing, setMissing] = useState(false);
  if (!color.pitch && game !== 'fab' && !missing) return <img src={`/img/icon/${game}/${color.id}`} alt="" onError={() => setMissing(true)} />;
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="11" fill={color.pitch ? '#0d0f12' : color.hex} stroke={color.hex} strokeWidth="1.5" />
      {color.pitch && DOTS[color.pitch].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="3.7" fill={color.hex} />)}
    </svg>
  );
}

export function ColorFilter({ game, selected, onChange }: { game: GameId; selected: string[]; onChange: (ids: string[]) => void }) {
  return (
    <div className="colors" role="group" aria-label="Filter by colour">
      {COLORS[game].map((c) => (
        <button key={c.id} type="button" aria-label={c.label} title={c.label} aria-pressed={selected.includes(c.id)} onClick={() => onChange(toggleColor(game, selected, c.id))}>
          <Logo game={game} color={c} /><span>{c.label}</span>
        </button>
      ))}
      {selected.length > 0 && <button type="button" className="clear" onClick={() => onChange([])}>Clear filter</button>}
    </div>
  );
}
