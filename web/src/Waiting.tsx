import { useLayoutEffect, useRef, useState } from 'react';
import { GAMES, table, type CardRef, type GameId, type MatchState, type Motion } from '../../shared/game.ts';
import { backgroundOf } from '../../shared/scenes.ts';
import { Back, Library, Picture, Pips, useBack, useStage } from './Overlay.tsx';
import { Backdrop } from './Background.tsx';
import { Clock } from './Clock.tsx';
import { useMatch } from './useMatch.ts';

/** Fills the space and keeps the hero in the middle, without leaving an empty edge. */
function Video({ url, focus, onFail }: Omit<Motion, 'file'> & { onFail: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [ratio, setRatio] = useState(0);
  useLayoutEffect(() => {
    const v = ref.current!;
    const spare = v.clientHeight * ratio - v.clientWidth;
    const at = spare > 0 ? ((focus / 100) * v.clientHeight * ratio - v.clientWidth / 2) / spare : 0.5;
    v.style.objectPosition = `${Math.min(1, Math.max(0, at)) * 100}% 50%`;
  });
  return <video ref={ref} className="wt-video" src={url} autoPlay muted loop playsInline onLoadedMetadata={(e) => setRatio(e.currentTarget.videoWidth / e.currentTarget.videoHeight)} onError={onFail} />;
}

/** The player's hero: the uploaded video, or the card itself in motion. */
function Hero({ card, game, video }: { card: CardRef | null; game: GameId; video: Motion | null }) {
  const back = useBack(game);
  const [failed, setFailed] = useState('');
  if (video && failed !== video.url) return <Video key={video.url} {...video} onFail={() => setFailed(video.url)} />;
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

export function WaitingScreen({ state, motions, skew }: { state: MatchState; motions: (Motion | null)[]; skew: number }) {
  const { board, format, sides, seatsOf } = table(state);
  const g = GAMES[state.game];
  return (
    <div className={`wt n${sides} seats${sides * seatsOf(0).length}`}>
      <Backdrop background={backgroundOf(state.scenes, 'waiting')} game={state.game} />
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
        {state.timer.enabled
          ? <div className="wt-timed">{state.waiting.title && <h1>{state.waiting.title}</h1>}<Clock timer={state.timer} skew={skew} /></div>
          : state.waiting.title && <h1>{state.waiting.title}</h1>}
        <p className="wt-round">{[state.roundLabel, format.label.replace(/ \(.*\)$/, '')].filter(Boolean).join(' · ')}</p>
      </header>
      {state.logos.length > 0 && <footer>{state.logos.map((url) => <div key={url}><Picture src={url} /></div>)}</footer>}
    </div>
  );
}

/** The same screen on its own page, for a separate OBS scene. */
export function Waiting() {
  const { state, library, motions, skew } = useMatch();
  const stage = useStage();
  if (!state) return null;
  return <Library.Provider value={library}><div className="ov" data-game={state.game} style={stage}><WaitingScreen state={state} motions={motions} skew={skew} /></div></Library.Provider>;
}
