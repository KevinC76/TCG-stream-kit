import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { GAMES, table, type GameId } from '../../shared/game.ts';
import { Credit } from './Credit.tsx';
import { HoldButton } from './HoldButton.tsx';
import { useMatch } from './useMatch.ts';

/** Running total of quick taps, so players know how much they changed without counting. */
function Recent({ value }: { value: number }) {
  const last = useRef(value);
  const [delta, setDelta] = useState(0);
  useEffect(() => {
    if (last.current === value) return;
    const d = value - last.current;
    last.current = value;
    setDelta((n) => n + d);
    const t = setTimeout(() => setDelta(0), 2000);
    return () => clearTimeout(t);
  }, [value]);
  return delta === 0 ? null : <b className="recent" aria-hidden="true">{delta > 0 ? `+${delta}` : `−${-delta}`}</b>;
}

export function Score({ game }: { game: GameId }) {
  const { state, online, act } = useMatch();
  if (!state) return <main className="score-note"><h1>Connecting to the server…</h1><p>If this takes long, make sure this phone is on the same Wi-Fi as the stream laptop.</p></main>;
  if (state.game !== game)
    return (
      <main className="score-note" data-game={state.game}>
        <h1>The table is playing {GAMES[state.game].label}</h1>
        <p>The {GAMES[game].label} score is locked until the operator switches to it.</p>
        <a className="btn primary" href={`/score/${state.game}`}>Open {GAMES[state.game].label} score</a>
        <Credit />
      </main>
    );

  const { board, format, sides, seatsOf } = table(state);
  const life = GAMES[game].counter === 'Life';
  const half = (side: number) => {
    const seats = seatsOf(side);
    const name = seats.map((i) => state.names[i] || `Player ${i + 1}`).join(' & ');
    const change = (delta: number) => { act({ type: 'score', game, side, delta }); navigator.vibrate?.(delta % 5 ? 12 : 30); };
    return (
      <section className="score-half" key={side} aria-label={name}>
        <h2><span>{name}</span><small><Recent key={`${format.id}-${sides}`} value={board.scores[side]} />{seats.map((i) => board.characters[i]?.name).filter(Boolean).join(' & ') || GAMES[game].counter}</small></h2>
        <div className="score-row">
          <HoldButton sign={-1} hold={life} disabled={!online} onChange={change} label={`Subtract 1, ${name}`}>−</HoldButton>
          <output aria-live="polite" style={{ '--digits': String(board.scores[side]).length } as CSSProperties}>{board.scores[side]}</output>
          <HoldButton sign={1} hold={life} disabled={!online} onChange={change} label={`Add 1, ${name}`}>+</HoldButton>
        </div>
      </section>
    );
  };
  const order = Array.from({ length: sides }, (_, i) => i);
  return (
    <main className={`score n${sides}`} data-game={game}>
      {order.slice(0, Math.ceil(sides / 2)).map(half)}
      <p className={`score-status ${online ? '' : 'off'}`} role="status">{online ? `${format.label}${life ? ' · hold + or − for 5' : ''}` : 'Connection lost, reconnecting…'}</p>
      {order.slice(Math.ceil(sides / 2)).map(half)}
      <Credit />
    </main>
  );
}
