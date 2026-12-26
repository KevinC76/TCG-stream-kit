import { useState } from 'react';
import { GAMES, table, type CardRef, type GameId, type MatchState } from '../../shared/game.ts';
import { Back, Library, Picture, Pips, useBack, useStage } from './Overlay.tsx';
import { useMatch } from './useMatch.ts';

/** The player's hero: the uploaded video, or the card itself in motion. */
function Hero({ card, game, video }: { card: CardRef | null; game: GameId; video: string | null }) {
  const back = useBack(game);
  const [failed, setFailed] = useState('');
  if (video && failed !== video) return <video key={video} className="wt-video" src={video} autoPlay muted loop playsInline onError={() => setFailed(video)} />;
  const art = card?.image ?? null;
  const face = card?.cutout ?? art;
  return (
    <>
      {art && <div className="wt-art"><Picture key={art} src={art} /></div>}
      <div className="wt-dust" />
      <div key={face ?? back} className={card?.cutout ? 'wt-figure' : 'wt-card'}>{face ? <Picture src={face} fallback={<Back src={back} game={game} />} /> : <Back src={back} game={game} />}</div>
    </>
  );
}

export function WaitingScreen({ state, motions }: { state: MatchState; motions: (string | null)[] }) {
  const { board, format, sides, seatsOf } = table(state);
  const g = GAMES[state.game];
  return (
    <div className={`wt n${sides} seats${sides * seatsOf(0).length}`}>
      <div className="wt-sides">
        {Array.from({ length: sides }, (_, side) => {
          const seats = seatsOf(side);
          const wins = state.roundWins[side];
          return (
            <section key={side}>
              <div className="wt-heroes">{seats.map((i) => <div key={i} className="wt-hero"><Hero card={board.characters[i]} game={state.game} video={motions[i] ?? null} /></div>)}</div>
              <div className="wt-plate">
                {seats.map((i) => <div key={i}><strong>{state.names[i]}</strong><span>{board.characters[i]?.name ?? ''}</span></div>)}
                <p><b>{wins}</b> round {wins === 1 ? 'win' : 'wins'} <Pips won={state.gameWins[side]} of={board.winsNeeded} /></p>
              </div>
            </section>
          );
        })}
      </div>
      <header>
        <p>{state.eventName || g.label}</p>
        {state.waiting.title && <h1>{state.waiting.title}</h1>}
        <p className="wt-round">{[state.roundLabel, format.label.replace(/ \(.*\)$/, '')].filter(Boolean).join(' · ')}</p>
      </header>
      {state.logos.length > 0 && <footer>{state.logos.map((url) => <div key={url}><Picture src={url} /></div>)}</footer>}
    </div>
  );
}

/** The same screen on its own page, for a separate OBS scene. */
export function Waiting() {
  const { state, library, motions } = useMatch();
  const stage = useStage();
  if (!state) return null;
  return <Library.Provider value={library}><div className="ov" data-game={state.game} style={stage}><WaitingScreen state={state} motions={motions} /></div></Library.Provider>;
}
