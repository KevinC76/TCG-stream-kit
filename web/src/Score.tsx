import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { GAMES, isBigScore, table, type GameId } from '../../shared/game.ts';
import { Clock } from './Clock.tsx';
import { Credit } from './Credit.tsx';
import { HoldButton } from './HoldButton.tsx';
import { Keypad } from './Keypad.tsx';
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
  const { state, online, skew, act } = useMatch();
  const [turned, setTurned] = useState(false);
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
  const { hold } = GAMES[game];
  const big = isBigScore(game);
  const half = (side: number) => {
    const seats = seatsOf(side);
    const name = seats.map((i) => state.names[i] || `Player ${i + 1}`).join(' & ');
    const change = (delta: number, from?: number) => { act({ type: 'score', game, side, delta, from }); navigator.vibrate?.(delta % 5 ? 12 : 30); };
    return (
      <section className="score-half" key={side} aria-label={name}>
        <h2><span>{name}</span><small><Recent key={`${format.id}-${sides}`} value={board.scores[side]} />{seats.map((i) => board.characters[i]?.name).filter(Boolean).join(' & ') || GAMES[game].counter}</small></h2>
        {big ? <Keypad key={`${format.id} ${state.gameWins} ${state.roundWins}`} game={game} score={board.scores[side]} start={board.start} name={name} disabled={!online} onChange={change} /> : <div className="score-row">
          <HoldButton sign={-1} hold={hold} disabled={!online} onChange={change} label={`Subtract 1, ${name}`}>−</HoldButton>
          <output aria-live="polite" style={{ '--digits': String(board.scores[side]).length } as CSSProperties}>{board.scores[side]}</output>
          <HoldButton sign={1} hold={hold} disabled={!online} onChange={change} label={`Add 1, ${name}`}>+</HoldButton>
        </div>}
      </section>
    );
  };
  const order = Array.from({ length: sides }, (_, i) => i);
  return (
    <main className={`score n${sides} ${big ? 'pads' : ''} ${turned && sides === 2 ? 'turned' : ''}`} data-game={game}>
      {order.slice(0, Math.ceil(sides / 2)).map(half)}
      <div className={`score-status ${online ? '' : 'off'}`}>
        <span role="status">{online ? `${format.label}${hold ? ' · hold + or − for 5' : ''}` : 'Connection lost, reconnecting…'}</span>
        <Clock timer={state.timer} skew={skew} />
        {big && sides === 2 && <button aria-pressed={turned} aria-label="Turn one side around, for a player across the table" onClick={() => setTurned(!turned)}>Turn</button>}
      </div>
      {order.slice(Math.ceil(sides / 2)).map(half)}
      <Credit />
    </main>
  );
}
