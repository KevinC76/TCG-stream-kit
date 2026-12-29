import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { GAMES, isBigScore, table, type CardRef, type GameId, type MatchState } from '../../shared/game.ts';
import { layoutFor, type Layout } from '../../shared/scenes.ts';
import { Clock } from './Clock.tsx';
import { useMatch } from './useMatch.ts';
import { WaitingScreen } from './Waiting.tsx';

const TURN_MS = 240;

/** Designed for 1920×1080, but always fills the whole window whatever its ratio. */
export function useStage() {
  const get = () => {
    const scale = Math.min(innerWidth / 1920, innerHeight / 1080);
    return { width: innerWidth / scale, height: innerHeight / scale, transform: `scale(${scale})` };
  };
  const [stage, set] = useState(get);
  useEffect(() => { const f = () => set(get()); addEventListener('resize', f); return () => removeEventListener('resize', f); }, []);
  return stage;
}

/** Adds up quick changes: three −1 taps show as −3. */
function Counter({ value, scope, big }: { value: number; scope: string; big: boolean }) {
  const last = useRef({ value, scope });
  const [delta, setDelta] = useState(0);
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    const prev = last.current;
    last.current = { value, scope };
    if (prev.scope !== scope) return setDelta(0);
    if (prev.value !== value) { setDelta((d) => d + value - prev.value); setBeat((b) => b + 1); }
  }, [value, scope]);
  useEffect(() => { if (!beat) return; const t = setTimeout(() => setDelta(0), 1600); return () => clearTimeout(t); }, [beat]);
  return (
    <div className={`ov-score ${big ? 'big' : value > 99 ? 'wide' : ''}`}>
      <span key={beat} className={beat ? 'hit' : ''}>{value}</span>
      {delta !== 0 && <em className={delta > 0 ? 'up' : 'down'}>{delta > 0 ? `+${delta}` : `−${-delta}`}</em>}
    </div>
  );
}

const preload = (src: string | null) => new Promise<void>((done) => {
  if (!src) return done();
  const img = new Image();
  img.onload = img.onerror = () => done();
  img.src = src;
});

/** Flips the card whenever `id` changes: the old face closes, the new one opens. */
function Flip({ id, src, className, children }: { id: string; src: string | null; className: string; children: ReactNode }) {
  const next = useRef({ id, children });
  next.current = { id, children };
  const [face, setFace] = useState({ id, children });
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (id === face.id) { setClosing(false); return; }
    let timer: ReturnType<typeof setTimeout>;
    let cancelled = false;
    // If the choice changes mid-flip, the old card shows until the new image is ready.
    setClosing(false);
    void preload(src).then(() => {
      if (cancelled) return;
      setClosing(true);
      timer = setTimeout(() => { setFace(next.current); setClosing(false); }, TURN_MS);
    });
    return () => { cancelled = true; clearTimeout(timer); };
  }, [id, src, face.id]);
  return <div className={`${className} flip ${closing ? 'closing' : ''}`}>{face.children}</div>;
}

/** An image that fails to load must never show a broken icon on stream. */
export function Picture({ src, className, fallback = null }: { src: string; className?: string; fallback?: ReactNode }) {
  const [broken, setBroken] = useState(false);
  return broken ? fallback : <img className={className} src={src} alt="" onError={() => setBroken(true)} />;
}

/** The version number changes on every upload, so a new card back is used right away. */
export const Library = createContext(0);
export const useBack = (game: GameId) => `/img/back/${game}?v=${useContext(Library)}`;
export const Back = ({ src, game }: { src: string; game: GameId }) => <div className="ov-back"><Picture key={src} src={src} fallback={<b>{GAMES[game].label}</b>} /></div>;

function Portrait({ card, game }: { card: CardRef | null; game: GameId }) {
  const back = useBack(game);
  const src = card ? card.cutout ?? card.image : null;
  return (
    <Flip id={src ? `${card!.id}|${src}` : back} src={src ?? back} className="ov-portrait">
      {src ? <div className={card!.cutout ? 'ov-cutout' : 'ov-crop'}><Picture key={src} src={src} fallback={<Back src={back} game={game} />} /></div> : <Back src={back} game={game} />}
    </Flip>
  );
}

function Battlefield({ card, game }: { card: CardRef | null; game: GameId }) {
  const back = useBack(game);
  const src = card?.image ?? null;
  return (
    <Flip id={card ? `${card.id}|${src}` : back} src={src ?? back} className={`ov-field ${card ? '' : 'empty'}`}>
      {src ? <Picture key={src} src={src} fallback={<Back src={back} game={game} />} /> : <Back src={back} game={game} />}
      {card && <p>{card.name}</p>}
    </Flip>
  );
}

/** The longest name decides, so every player at the table gets the same size. */
function nameSize(names: string[], layout: Layout, tight: boolean, multi: boolean, bare: boolean) {
  const longest = Math.max(...names.map((n) => n.length));
  const limit = { right: bare && !multi ? 24 : tight || multi ? 12 : 14, full: 17, sides: multi ? 16 : 14, faces: 14 }[layout];
  return longest <= limit ? '' : layout === 'right' && !(bare && !multi) && longest > 22 ? 'xlong' : 'long';
}

function Player({ state, side, layout, size }: { state: MatchState; side: number; layout: Layout; size: string }) {
  const t = table(state);
  const { board } = t;
  const seats = t.seatsOf(side);
  const multi = t.sides > 2;
  const out = GAMES[state.game].ko && multi && board.scores[side] === 0;
  const names = seats.map((i) => state.names[i]);
  const wins = state.roundWins[side];
  return (
    <section className={`ov-player side-${side} ${seats.length > 1 ? 'team' : ''} ${out ? 'out' : ''}`}>
      {/* In Player cameras OBS shows the player's camera through this hole. */}
      <div className="ov-portraits">{layout !== 'faces' && seats.map((i) => <Portrait key={i} card={board.characters[i]} game={state.game} />)}</div>
      {t.battlefield && <div className="ov-fields">{seats.map((i) => <div key={i}>{board.battlefields[i].map((card, n) => <Battlefield key={n} card={card} game={state.game} />)}</div>)}</div>}
      <div className="ov-plate">
        <div className="ov-id">
          {names.map((n, i) => <strong key={i} className={size}>{n}</strong>)}
          {seats.length === 1 && <span>{board.characters[seats[0]]?.name ?? ''}</span>}
        </div>
        {/* Right column has them in the middle box for two sides. */}
        {state.scenes.show.roundWins && (layout !== 'right' || (multi && wins > 0)) && <b className="ov-wins">{wins}<small>{wins === 1 ? 'win' : 'wins'}</small></b>}
        <Counter big={isBigScore(state.game)} value={board.scores[side]} scope={[state.game, board.format, ...names, state.gameWins, state.roundWins].join('|')} />
      </div>
    </section>
  );
}

export const Pips = ({ won, of }: { won: number; of: number }) => <i className="ov-pips">{Array.from({ length: of }, (_, i) => <b key={i} className={i < won ? 'on' : ''} />)}</i>;

function Spotlight({ game, card, mode }: { game: GameId } & MatchState['spotlight']) {
  const open = mode === 'show' && card !== null;
  const back = useBack(game);
  const src = open ? card.image : null;
  return (
    <div className={`ov-spot ${open ? 'in' : ''}`}>
      <Flip id={open ? `${card.id}|${src}` : back} src={open ? src : back} className="ov-spot-card">
        {open ? (src ? <Picture key={src} src={src} fallback={<p>{card.name}</p>} /> : <p>{card.name}</p>) : <Back src={back} game={game} />}
      </Flip>
    </div>
  );
}

/** Each logo's size depends on how many there are, and images are never cropped. */
export const Logos = ({ urls }: { urls: string[] }) => urls.length === 0 ? null : (
  <div className={`ov-logos l${urls.length}`}>{urls.map((url) => <div key={url}><Picture src={url} /></div>)}</div>
);

export function Overlay({ show }: { show: 'all' | 'scoreboard' | 'spotlight' }) {
  const { state, library, motions, skew } = useMatch();
  const stage = useStage();
  if (!state) return null; // never show an error message on stream
  const g = GAMES[state.game];
  const { board, format, sides } = table(state);
  const duel = sides === 2;
  const parts = state.scenes.show;
  // The card on its own page has no camera or players to make room for.
  const layout = show === 'spotlight' ? 'right' : layoutFor(state.scenes.layout, sides);
  const bare = layout === 'right' && !parts.card && !parts.logos;
  const size = format.team ? (state.names.some((n) => n.length > 22) ? 'long xlong' : 'long') : nameSize(state.names.slice(0, sides), layout, isBigScore(state.game), !duel, bare);
  const event = state.eventName || g.label;
  const fit = [duel ? 'duel' : 'multi', `n${sides}`, bare ? 'wide-bars' : '', parts.card || bare ? '' : 'only-logos', parts.logos || bare ? '' : 'only-card', layout === 'faces' ? 'faces' : ''].join(' ');
  return (
    <Library.Provider value={library}>
    <div className={`ov show-${show} ${fit}`} data-layout={layout === 'faces' ? 'sides' : layout} data-big={isBigScore(state.game) || undefined} data-game={state.game} style={stage}>
      {show !== 'spotlight' && (
        <main className="ov-main">
          {Array.from({ length: sides }, (_, i) => <Player key={`${state.game}-${format.id}-${i}`} state={state} side={i} layout={layout} size={size} />)}
          <section className="ov-mid">
            <Clock timer={state.timer} skew={skew} />
            {parts.eventName && <p className={event.length > 30 ? 'long' : ''}>{event}</p>}
            {duel ? (
              <>
                <div className="ov-games"><Pips won={state.gameWins[0]} of={board.winsNeeded} /><span>{state.roundLabel || 'Game'}</span><Pips won={state.gameWins[1]} of={board.winsNeeded} /></div>
                {parts.roundWins && <div className="ov-rounds"><b>{state.roundWins[0]}</b><span>Round wins</span><b>{state.roundWins[1]}</b></div>}
              </>
            ) : <div className="ov-label">{state.roundLabel}</div>}
            <small className="fmt">{format.label.replace(/ \(.*\)$/, '')}{g.target ? ` · ${board.target} ${g.note}` : g.note && ` · ${g.note}`}</small>
          </section>
        </main>
      )}
      <aside className="ov-side">
        {show !== 'scoreboard' && parts.card && <Spotlight game={state.game} {...state.spotlight} />}
        {show !== 'spotlight' && parts.logos && <Logos urls={state.logos} />}
      </aside>
      {show === 'all' && state.waiting.on && <WaitingScreen state={state} motions={motions} skew={skew} />}
    </div>
    </Library.Provider>
  );
}
