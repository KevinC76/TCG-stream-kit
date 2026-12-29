import { useEffect, useState } from 'react';
import { bracketRounds, roundName, type Bracket as Cut, type BracketMatch, type Entrant } from '../../shared/bracket.ts';
import { GAMES, table } from '../../shared/game.ts';
import { backgroundOf } from '../../shared/scenes.ts';
import { Backdrop } from './Background.tsx';
import { useStage } from './Overlay.tsx';
import { useMatch } from './useMatch.ts';

/** Long enough to read 16 names. */
const TURN_MS = 20_000;
const long = (name: string) => (name.length > 24 ? 'long' : '');

function Side({ seed, entrant, match, decks }: { seed: number | null; entrant?: Entrant; match: BracketMatch; decks: boolean }) {
  if (!entrant) return <div className="tbd"><i /><div className="who"><strong>To be decided</strong></div></div>;
  const won = match.winner === seed;
  return (
    <div className={match.bye ? '' : won ? 'won' : match.winner ? 'lost' : ''}>
      <i>{seed}</i>
      <div className="who"><strong className={long(entrant.name)}>{entrant.name}</strong>{decks && !match.bye && entrant.deck && <small>{entrant.deck}</small>}</div>
      {match.bye ? <span className="tag">Bye</span> : won && <svg viewBox="0 0 26 26" role="img" aria-label="Won"><path d="M4 14l6 6L22 6" fill="none" stroke="var(--accent)" strokeWidth="4" /></svg>}
    </div>
  );
}

function Box({ b, match, decks }: { b: Cut; match: BracketMatch; decks: boolean }) {
  const seeds = match.bye ? [match.winner] : match.seeds;
  return <div className={`br-box ${match.bye ? 'bye' : ''}`}>{seeds.map((seed, i) => <Side key={i} seed={seed} entrant={b.entrants[(seed ?? 0) - 1]} match={match} decks={decks} />)}</div>;
}

function useHalf(b: Cut | null | undefined, split: boolean): 0 | 1 {
  const [turn, setTurn] = useState<0 | 1>(0);
  const auto = split && b?.half === 'auto';
  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => setTurn((n) => (n ? 0 : 1)), TURN_MS);
    return () => clearInterval(t);
  }, [auto]);
  return auto ? turn : b?.half === 'bottom' ? 1 : 0;
}

/** The top cut. Above 16 players one half at a time, with the final on both. */
export function Bracket() {
  const { state } = useMatch();
  const stage = useStage();
  const b = state?.bracket;
  const rounds = b ? bracketRounds(b) : [];
  const size = 2 ** rounds.length;
  const split = size > 16;
  const half = useHalf(b, split);
  if (!state) return null;
  const final = rounds.at(-1)?.[0];
  const champion = final?.winner ? b!.entrants[final.winner - 1] : null;
  const decks = size <= 8;
  const shown = split ? rounds.slice(0, -1).map((list) => list.slice((half * list.length) / 2, ((half + 1) * list.length) / 2)) : rounds;
  const winner = champion && <div className="br-champ"><span>Winner</span><strong className={long(champion.name)}>{champion.name}</strong>{champion.deck && <small>{champion.deck}</small>}</div>;
  return (
    <div className="ov" data-game={state.game} style={stage}>
      <Backdrop background={backgroundOf(state.scenes, 'bracket')} game={state.game} />
      {b && (
        <main className="sheet">
          <header>
            <h1>Top {b.entrants.length}</h1>
            <p>{[state.eventName || GAMES[state.game].label, table(state).format.label.replace(/ \(.*\)$/, '')].join(' · ')}</p>
            {split && <div className="part"><span>{half ? 'Bottom' : 'Top'} half</span><i className={half ? '' : 'on'} /><i className={half ? 'on' : ''} /></div>}
          </header>
          <div key={half} className={`br p${split ? 16 : size}`}>
            {shown.map((list, r) => (
              <section key={r}>
                <h2>{roundName(size / 2 ** r)}</h2>
                <div className="br-col">
                  {list.map((match, i) => (
                    <div key={i} className={`br-m ${match.winner ? 'done' : ''}`}>
                      <Box b={b} match={match} decks={decks} />
                      {r === shown.length - 1 && (split ? <div className="br-next"><h2>Final</h2><Box b={b} match={final!} decks={false} />{winner}</div> : winner)}
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </main>
      )}
    </div>
  );
}
