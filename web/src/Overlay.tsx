import { useEffect, useRef, useState } from 'react';
import { GAMES, type CardRef, type MatchState, type Side } from '../../shared/game.ts';
import { useMatch } from './useMatch.ts';

function useScale() {
  const get = () => Math.min(innerWidth / 1920, innerHeight / 1080);
  const [scale, set] = useState(get);
  useEffect(() => { const f = () => set(get()); addEventListener('resize', f); return () => removeEventListener('resize', f); }, []);
  return scale;
}

/** Menjumlahkan perubahan beruntun: tiga ketukan −1 tampil sebagai −3. */
function Counter({ value, scope }: { value: number; scope: string }) {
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
    <div className="ov-score">
      <span key={beat} className={beat ? 'hit' : ''}>{value}</span>
      {delta !== 0 && <em className={delta > 0 ? 'up' : 'down'}>{delta > 0 ? `+${delta}` : `−${-delta}`}</em>}
    </div>
  );
}

function Portrait({ card }: { card: CardRef | null }) {
  const [broken, setBroken] = useState('');
  const src = card?.cutout ?? card?.image;
  if (!card || !src || broken === src) return null;
  return <div key={src} className={card.cutout ? 'ov-cutout' : 'ov-crop'}><img src={src} alt="" onError={() => setBroken(src)} /></div>;
}

function Player({ state, side }: { state: MatchState; side: Side }) {
  const board = state.boards[state.game];
  const field = GAMES[state.game].battlefield ? board.battlefields[side] : null;
  const character = board.characters[side];
  return (
    <section className={`ov-player side-${side} ${GAMES[state.game].character ? '' : 'plain'}`}>
      <div className="ov-portrait"><Portrait card={character} /></div>
      {field && <figure className="ov-field" key={field.id}>{field.image && <img src={field.image} alt="" />}<figcaption>{field.name}</figcaption></figure>}
      <div className="ov-plate">
        <div className="ov-id">
          <strong className={state.names[side].length > 13 ? 'long' : ''}>{state.names[side]}</strong>
          <span>{character?.name ?? ''}</span>
        </div>
        <Counter value={board.scores[side]} scope={state.game} />
      </div>
    </section>
  );
}

const Pips = ({ won, of }: { won: number; of: number }) => <i className="ov-pips">{Array.from({ length: of }, (_, i) => <b key={i} className={i < won ? 'on' : ''} />)}</i>;

function Spotlight({ card, visible }: { card: CardRef | null; visible: boolean }) {
  // Kartu terakhir disimpan supaya animasi keluar tetap punya gambar.
  const [shown, setShown] = useState(card);
  useEffect(() => {
    if (!card?.image) { if (!card) return; setShown(card); return; }
    const img = new Image();
    img.onload = () => setShown(card);
    img.src = card.image;
    return () => { img.onload = null; };
  }, [card]);
  const ready = visible && card !== null && shown?.id === card.id;
  return <div className={`ov-spot ${ready ? 'in' : ''}`}>{shown && (shown.image ? <img src={shown.image} alt="" /> : <p>{shown.name}</p>)}</div>;
}

export function Overlay({ show }: { show: 'all' | 'scoreboard' | 'spotlight' }) {
  const { state } = useMatch();
  const scale = useScale();
  if (!state) return null; // jangan pernah menampilkan pesan error di stream
  const g = GAMES[state.game];
  return (
    <div className={`ov show-${show}`} data-game={state.game} style={{ transform: `scale(${scale})` }}>
      {show !== 'spotlight' && (
        <>
          <Player state={state} side={0} />
          <Player state={state} side={1} />
          <section className="ov-mid">
            {state.logo && <img src={state.logo} alt="" />}
            <p>{state.eventName || g.label}</p>
            <div className="ov-games"><Pips won={state.gameWins[0]} of={state.winsNeeded} /><span>{state.roundLabel || 'Game'}</span><Pips won={state.gameWins[1]} of={state.winsNeeded} /></div>
            <div className="ov-rounds"><b>{state.roundWins[0]}</b><span>Round wins</span><b>{state.roundWins[1]}</b></div>
            {state.game === 'riftbound' && <small>Menang di {state.target} poin</small>}
          </section>
        </>
      )}
      {show !== 'scoreboard' && <Spotlight {...state.spotlight} />}
    </div>
  );
}
