import { GAMES, isBigScore, table, type MatchState } from '../../../shared/game.ts';
import { Field, Stepper, thumb, type Match, type Pick, type Slot } from './fields.tsx';

export function PlayerPanel({ m, s, side, pick }: { m: Match; s: MatchState; side: number; pick: (p: Pick) => void }) {
  const g = GAMES[s.game];
  const { board: b, character, seatsOf } = table(s);
  const score = (delta: number) => m.act({ type: 'score', game: s.game, side, delta });
  const big = isBigScore(s.game);
  const steps = big ? [-1000, -500, -100, 100, 500, 1000] : g.hold ? [-5, -1, 1, 5] : [-1, 1];
  const slot = (key: Slot, seat: number, label: string, index = 0) => {
    const card = key === 'characters' ? b.characters[seat] : b.battlefields[seat][index];
    return (
      <div className="slot" role="group" aria-label={`${label}, ${s.names[seat] || `Player ${seat + 1}`}`} key={`${key}${seat}${index}`}>
        {card?.image ? <img src={thumb(card.image)} alt="" /> : <span className="noimg" />}
        <div><small>{label}</small><b>{card?.name ?? 'Face down'}</b></div>
        <span className="slot-act">
          {card && <button className="link" aria-label="Hide card" onClick={() => m.act({ type: 'setCard', slot: key, seat, index, card: null })}>Hide</button>}
          <button className="btn" onClick={() => pick({ slot: key, seat, index })}>{card ? 'Change' : 'Choose'}</button>
        </span>
      </div>
    );
  };
  return (
    <section className="panel player" id={`p${side + 1}`}>
      {seatsOf(side).map((seat) => <Field key={seat} label={`Player ${seat + 1} name`} value={s.names[seat]} onSave={(name) => m.act({ type: 'setName', seat, name })} />)}
      <div className={`big-score ${big ? 'thousands' : ''}`}>
        <Field label={g.counter} number value={b.scores[side]} onSave={(v) => m.act({ type: 'setScore', game: s.game, side, value: Number(v) })} />
        <div className={big ? 'six' : steps.length > 2 ? 'four' : ''}>{steps.map((d) => <button key={d} onClick={() => score(d)}>{d > 0 ? `+${d}` : `−${-d}`}</button>)}</div>
      </div>
      <Stepper label="Game wins" value={s.gameWins[side]} onSet={(value) => m.act({ type: 'setWins', field: 'gameWins', side, value })} onAdd={(delta) => m.act({ type: 'addWins', field: 'gameWins', side, delta })} />
      <Stepper label="Round wins" value={s.roundWins[side]} onSet={(value) => m.act({ type: 'setWins', field: 'roundWins', side, value })} onAdd={(delta) => m.act({ type: 'addWins', field: 'roundWins', side, delta })} />
      <div className="row">
        <button className="btn primary" onClick={() => m.act({ type: 'winGame', side })}>Win game</button>
        <button className="btn" onClick={() => m.act({ type: 'winRound', side })}>Win round</button>
      </div>
      {seatsOf(side).map((seat) => [slot('characters', seat, character), g.battlefield && b.battlefields[seat].map((_, n) => slot('battlefields', seat, `Battlefield ${n + 1}`, n))])}
    </section>
  );
}
