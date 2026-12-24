import type { CSSProperties } from 'react';
import { GAMES, table, type GameId } from '../../shared/game.ts';
import { Credit } from './Credit.tsx';
import { HoldButton } from './HoldButton.tsx';
import { useMatch } from './useMatch.ts';

export function Score({ game }: { game: GameId }) {
  const { state, online, act } = useMatch();
  if (!state) return <main className="score-note"><p>Menyambung ke server…</p></main>;
  if (state.game !== game)
    return (
      <main className="score-note" data-game={state.game}>
        <h1>Meja sedang memainkan {GAMES[state.game].label}</h1>
        <p>Skor {GAMES[game].label} terkunci sampai operator menggantinya.</p>
        <a className="btn primary" href={`/score/${state.game}`}>Buka skor {GAMES[state.game].label}</a>
        <Credit />
      </main>
    );

  const { board, format, sides, seatsOf } = table(state);
  const life = GAMES[game].counter === 'Life';
  const half = (side: number) => {
    const seats = seatsOf(side);
    const name = seats.map((i) => state.names[i] || `Pemain ${i + 1}`).join(' & ');
    const change = (delta: number) => { act({ type: 'score', game, side, delta }); navigator.vibrate?.(delta % 5 ? 12 : 30); };
    return (
      <section className="score-half" key={side} aria-label={name}>
        <h2>{name}<small>{seats.map((i) => board.characters[i]?.name).filter(Boolean).join(' & ') || GAMES[game].counter}</small></h2>
        <div className="score-row">
          <HoldButton sign={-1} hold={life} disabled={!online} onChange={change} label={`Kurangi 1, ${name}`}>−</HoldButton>
          <output aria-live="polite" style={{ '--digits': String(board.scores[side]).length } as CSSProperties}>{board.scores[side]}</output>
          <HoldButton sign={1} hold={life} disabled={!online} onChange={change} label={`Tambah 1, ${name}`}>+</HoldButton>
        </div>
      </section>
    );
  };
  const order = Array.from({ length: sides }, (_, i) => i);
  return (
    <main className={`score n${sides}`} data-game={game}>
      {order.slice(0, Math.ceil(sides / 2)).map(half)}
      <p className="score-status" role="status">{online ? `${format.label}${life ? ' · tahan + atau − untuk 5' : ''}` : 'Koneksi terputus, menyambung lagi…'}</p>
      {order.slice(Math.ceil(sides / 2)).map(half)}
      <Credit />
    </main>
  );
}
