import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { GAMES, table, type CardRef, type GameId, type MatchState } from '../../shared/game.ts';
import { useMatch } from './useMatch.ts';

const TURN_MS = 240;

/** Dirancang untuk 1920×1080, tetapi selalu mengisi seluruh jendela apa pun rasionya. */
function useStage() {
  const get = () => {
    const scale = Math.min(innerWidth / 1920, innerHeight / 1080);
    return { width: innerWidth / scale, height: innerHeight / scale, transform: `scale(${scale})` };
  };
  const [stage, set] = useState(get);
  useEffect(() => { const f = () => set(get()); addEventListener('resize', f); return () => removeEventListener('resize', f); }, []);
  return stage;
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
    <div className={`ov-score ${value > 99 ? 'wide' : ''}`}>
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

/** Membalik kartu setiap kali `id` berubah: muka lama menutup, muka baru membuka. */
function Flip({ id, src, className, children }: { id: string; src: string | null; className: string; children: ReactNode }) {
  const next = useRef({ id, children });
  next.current = { id, children };
  const [face, setFace] = useState({ id, children });
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (id === face.id) { setClosing(false); return; }
    let timer: ReturnType<typeof setTimeout>;
    let cancelled = false;
    // Bila pilihan berubah di tengah putaran, kartu lama tampil dulu sampai gambar baru siap.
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

/** Gambar yang gagal dimuat tidak boleh menampilkan ikon rusak di stream. */
function Picture({ src, className, fallback = null }: { src: string; className?: string; fallback?: ReactNode }) {
  const [broken, setBroken] = useState(false);
  return broken ? fallback : <img className={className} src={src} alt="" onError={() => setBroken(true)} />;
}

/** Nomor versi berubah saat ada upload, supaya belakang kartu baru langsung dipakai. */
const Library = createContext(0);
const useBack = (game: GameId) => `/img/back/${game}?v=${useContext(Library)}`;
const Back = ({ src }: { src: string }) => <div className="ov-back"><Picture key={src} src={src} /></div>;

function Portrait({ card, game }: { card: CardRef | null; game: GameId }) {
  const back = useBack(game);
  const src = card ? card.cutout ?? card.image : null;
  return (
    <Flip id={src ? `${card!.id}|${src}` : back} src={src ?? back} className="ov-portrait">
      {src ? <div className={card!.cutout ? 'ov-cutout' : 'ov-crop'}><Picture key={src} src={src} fallback={<Back src={back} />} /></div> : <Back src={back} />}
    </Flip>
  );
}

function Battlefield({ card, game }: { card: CardRef | null; game: GameId }) {
  const back = useBack(game);
  const src = card?.image ?? null;
  return (
    <Flip id={card ? `${card.id}|${src}` : back} src={src ?? back} className="ov-field">
      {src ? <Picture key={src} src={src} fallback={<Back src={back} />} /> : <Back src={back} />}
      {card && <p>{card.name}</p>}
    </Flip>
  );
}

function Player({ state, side }: { state: MatchState; side: number }) {
  const t = table(state);
  const { board } = t;
  const seats = t.seatsOf(side);
  const multi = t.sides > 2;
  const out = GAMES[state.game].ko && multi && board.scores[side] === 0;
  const names = seats.map((i) => state.names[i]);
  return (
    <section className={`ov-player side-${side} ${t.character ? '' : 'plain'} ${seats.length > 1 ? 'team' : ''} ${out ? 'out' : ''}`}>
      {t.character && <div className="ov-portraits">{seats.map((i) => <Portrait key={i} card={board.characters[i]} game={state.game} />)}</div>}
      {t.battlefield && <div className="ov-fields">{seats.map((i) => <div key={i}>{board.battlefields[i].map((card, n) => <Battlefield key={n} card={card} game={state.game} />)}</div>)}</div>}
      <div className="ov-plate">
        <div className="ov-id">
          {names.map((n, i) => <strong key={i} className={n.length > 13 || names.length > 1 ? 'long' : ''}>{n}</strong>)}
          {seats.length === 1 && t.character && <span>{board.characters[seats[0]]?.name ?? ''}</span>}
        </div>
        {multi && state.roundWins[side] > 0 && <b className="ov-wins">{state.roundWins[side]}<small>win</small></b>}
        <Counter value={board.scores[side]} scope={[state.game, board.format, ...names, state.gameWins, state.roundWins].join('|')} />
      </div>
    </section>
  );
}

const Pips = ({ won, of }: { won: number; of: number }) => <i className="ov-pips">{Array.from({ length: of }, (_, i) => <b key={i} className={i < won ? 'on' : ''} />)}</i>;

function Spotlight({ game, card, mode }: { game: GameId } & MatchState['spotlight']) {
  const open = mode === 'show' && card !== null;
  const back = useBack(game);
  const src = open ? card.image : null;
  return (
    <div className={`ov-spot ${mode === 'off' ? 'off' : ''} ${open ? 'in' : ''}`}>
      <Flip id={open ? `${card.id}|${src}` : back} src={open ? src : back} className="ov-spot-card">
        {open ? (src ? <Picture key={src} src={src} fallback={<p>{card.name}</p>} /> : <p>{card.name}</p>) : <Back src={back} />}
      </Flip>
    </div>
  );
}

/** Ukuran tiap logo mengikuti jumlahnya, dan gambarnya tidak pernah terpotong. */
const Logos = ({ urls }: { urls: string[] }) => urls.length === 0 ? null : (
  <div className={`ov-logos l${urls.length}`}>{urls.map((url) => <div key={url}><Picture src={url} /></div>)}</div>
);

export function Overlay({ show }: { show: 'all' | 'scoreboard' | 'spotlight' }) {
  const { state, library } = useMatch();
  const stage = useStage();
  if (!state) return null; // jangan pernah menampilkan pesan error di stream
  const g = GAMES[state.game];
  const { board, format, sides } = table(state);
  const duel = sides === 2;
  return (
    <Library.Provider value={library}>
    <div className={`ov show-${show} ${duel ? 'duel' : 'multi'}`} data-game={state.game} style={stage}>
      {show !== 'spotlight' && (
        <main className="ov-main">
          {Array.from({ length: sides }, (_, i) => <Player key={`${state.game}-${format.id}-${i}`} state={state} side={i} />)}
          <section className="ov-mid">
            <p>{state.eventName || g.label}</p>
            {duel ? (
              <>
                <div className="ov-games"><Pips won={state.gameWins[0]} of={board.winsNeeded} /><span>{state.roundLabel || 'Game'}</span><Pips won={state.gameWins[1]} of={board.winsNeeded} /></div>
                <div className="ov-rounds"><b>{state.roundWins[0]}</b><span>Round wins</span><b>{state.roundWins[1]}</b></div>
              </>
            ) : <div className="ov-label">{state.roundLabel}</div>}
            <small>{format.label.replace(/ \(.*\)$/, '')}{state.game === 'riftbound' ? ` · ${board.target} poin` : ''}</small>
          </section>
        </main>
      )}
      <aside className="ov-side">
        {show !== 'scoreboard' && <Spotlight game={state.game} {...state.spotlight} />}
        {show !== 'spotlight' && <Logos urls={state.logos} />}
      </aside>
    </div>
    </Library.Provider>
  );
}
