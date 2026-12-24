import { GAMES, type GameId, type Side } from '../../shared/game.ts';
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
      </main>
    );

  const board = state.boards[game];
  const big = game === 'fab' || game === 'mtg';
  const half = (side: Side) => {
    const name = state.names[side] || `Pemain ${side + 1}`;
    const change = (delta: number) => () => { act({ type: 'score', game, side, delta }); navigator.vibrate?.(12); };
    return (
      <section className="score-half" key={side} aria-label={name}>
        <h2>{name}<small>{board.characters[side]?.name ?? GAMES[game].counter}</small></h2>
        <div className="score-row">
          <button disabled={!online} onClick={change(-1)} aria-label={`Kurangi 1, ${name}`}>−</button>
          <output aria-live="polite">{board.scores[side]}</output>
          <button disabled={!online} onClick={change(1)} aria-label={`Tambah 1, ${name}`}>+</button>
        </div>
        {big && <div className="score-steps">{[-10, -5, 5, 10].map((d) => <button key={d} disabled={!online} onClick={change(d)}>{d > 0 ? `+${d}` : `−${-d}`}</button>)}</div>}
      </section>
    );
  };
  return (
    <main className="score" data-game={game}>
      {half(0)}
      <p className="score-status" role="status">{online ? `${GAMES[game].label} · ${GAMES[game].counter}` : 'Koneksi terputus, menyambung lagi…'}</p>
      {half(1)}
    </main>
  );
}
