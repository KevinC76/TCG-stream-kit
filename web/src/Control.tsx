import { useEffect, useRef, useState } from 'react';
import { KEY_CARD } from '../../shared/formats.ts';
import { GAMES, GAME_IDS, table, type GameId } from '../../shared/game.ts';
import { Credit } from './Credit.tsx';
import { Gallery } from './control/Gallery.tsx';
import { MatchPanel } from './control/MatchPanel.tsx';
import { MetagameView } from './control/MetagameView.tsx';
import { PlayerPanel } from './control/PlayerPanel.tsx';
import { LiveNow, StreamView, checkObs } from './control/StreamView.tsx';
import { TimerPanel } from './control/TimerPanel.tsx';
import { TopCutView } from './control/TopCutView.tsx';
import { WaitingPanel } from './control/WaitingPanel.tsx';
import { Confirm, Login, type Ask } from './control/dialogs.tsx';
import type { Pick } from './control/fields.tsx';
import { useMatch } from './useMatch.ts';

const VIEWS = { match: 'Match', stream: 'Stream', metagame: 'Metagame', bracket: 'Top cut' };
type View = keyof typeof VIEWS;
const VIEW_KEY = 'overlay-view';

function Addresses({ game }: { game: GameId }) {
  const [info, set] = useState<{ addresses: string[]; port: number } | null>(null);
  useEffect(() => { fetch('/api/info').then((r) => r.json()).then(set, () => {}); }, []);
  if (!info) return null;
  const hosts = info.addresses.length ? info.addresses : ['localhost'];
  return (
    <section className="panel">
      <h2>Addresses</h2>
      <dl className="addr">
        <dt>Score on phones (same Wi-Fi)</dt>{hosts.map((h) => <dd key={h}>http://{h}:{info.port}/score/{game}</dd>)}
        <dt>OBS on this laptop</dt><dd>http://localhost:{info.port}/overlay</dd>
      </dl>
    </section>
  );
}

export function Control() {
  const m = useMatch();
  const s = m.state;
  const [picking, setPicking] = useState<Pick | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (picking) { dialog.current?.showModal(); if (matchMedia('(pointer: fine)').matches) dialog.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus(); } else dialog.current?.close(); }, [picking]);
  // Another laptop switched the game, so any open dialog no longer applies.
  useEffect(() => { setPicking(null); setAsk(null); }, [s?.game, s && s.boards[s.game].format]);
  // Keep the panel visible during short disconnects; the PIN screen is only for people who have not signed in.
  const [entered, setEntered] = useState(false);
  useEffect(() => { if (m.operator) setEntered(true); else if (m.online && m.message) setEntered(false); }, [m.operator, m.online, m.message]);
  const [view, setView] = useState<View>(() => { const v = sessionStorage.getItem(VIEW_KEY); return v !== null && Object.hasOwn(VIEWS, v) ? (v as View) : 'match'; });
  const open = (v: View) => { sessionStorage.setItem(VIEW_KEY, v); setView(v); scrollTo(0, 0); };
  // The server also sends every change; this is for the first look after signing in or reconnecting.
  useEffect(() => { if (m.operator) void checkObs(m); }, [m.operator]);
  if (!s || !entered) return <Login m={m} />;

  const g = GAMES[s.game];
  const { board, format, sides, character } = table(s);
  const { spotlight } = s;
  const spotText = { show: 'shown on stream', back: 'face down' }[spotlight.mode];
  // Laptops can type right away; on phones the keyboard would cover the card buttons.
  const focusSearch = () => { if (matchMedia('(pointer: fine)').matches) setTimeout(() => document.querySelector<HTMLInputElement>('#cards input[type=search]')?.focus({ preventScroll: true })); };
  const played = s.gameWins.some((n) => n > 0);
  const changeGame = (id: GameId) => {
    const run = () => m.act({ type: 'setGame', game: id });
    if (id === s.game || !played) return run();
    setAsk({ title: `Switch to ${GAMES[id].label}?`, text: 'Game wins go back to 0 and player phones move to this game.', yes: 'Switch game', run });
  };
  return (
    <main className="control" data-game={s.game}>
      <header>
        <div className="tabs" role="group" aria-label="Game">
          {GAME_IDS.map((id) => <button key={id} aria-pressed={id === s.game} onClick={() => changeGame(id)}>{GAMES[id].label}</button>)}
        </div>
        <label className="field game-select"><span>Game</span>
          <select value={s.game} disabled={!m.operator} onChange={(e) => changeGame(e.target.value as GameId)}>{GAME_IDS.map((id) => <option key={id} value={id}>{GAMES[id].label}</option>)}</select>
        </label>
        <div className="bar">
          <nav className="views" aria-label="Views">{(Object.keys(VIEWS) as View[]).map((v) => <button key={v} aria-current={v === view ? 'page' : undefined} onClick={() => open(v)}>{VIEWS[v]}</button>)}</nav>
          {view === 'match' && <nav className="jump" aria-label="Jump to section">
            {Array.from({ length: sides }, (_, side) => <a key={side} href={`#p${side + 1}`} aria-label={`P${side + 1}, ${format.team ? 'team' : 'player'} ${side + 1}`}>P{side + 1}</a>)}
            <a href="#match" aria-label="Match settings">Match</a>
            <a href="#timer" aria-label="Round timer">Timer</a>
            <a href="#waiting" aria-label="Waiting screen">Waiting</a>
            <a href="#cards" onClick={focusSearch} aria-label="Card spotlight">Cards</a>
          </nav>}
          <LiveNow m={m} s={s} />
          <button className="btn" onClick={m.undo} disabled={!m.canUndo || !m.operator}>Undo</button>
          <span className={`conn ${m.online ? '' : 'off'}`} role="status">{m.online ? 'Connected' : 'Disconnected, reconnecting…'}</span>
        </div>
      </header>
      <fieldset disabled={!m.operator}>
        {view === 'stream' && <StreamView m={m} s={s} />}
        {/* These stay in the page, so a half-typed list survives a look at another view. */}
        <div hidden={view !== 'metagame'}><MetagameView key={s.game} m={m} s={s} open={view === 'metagame'} /></div>
        <div hidden={view !== 'bracket'}><TopCutView m={m} s={s} ask={setAsk} /></div>
        {view === 'match' && <>
        <div className={`grid n${sides}`}>
          {Array.from({ length: sides }, (_, side) => <PlayerPanel key={`${s.game}-${side}`} m={m} s={s} side={side} pick={setPicking} />)}
          <MatchPanel m={m} s={s} ask={setAsk} />
        </div>
        <p className="hint">Win game: +1 game win and the score resets. Win round: +1 round win and game wins go back to 0. You can type directly into any number.</p>
        <TimerPanel m={m} timer={s.timer} />
        <WaitingPanel m={m} s={s} pick={setPicking} />
        <section className="panel" id="cards">
          <div className="spot-head">
            <h2>Card spotlight</h2>
            <span>{spotlight.card ? `${spotlight.card.name}: ${spotText}` : `Card ${spotText}. Click a card to show it on stream.`}</span>
            {spotlight.card && spotlight.mode !== 'show' && <button className="btn primary" onClick={() => m.act({ type: 'spotlightMode', mode: 'show' })}>Show card</button>}
            {spotlight.mode !== 'back' && <button className={`btn ${spotlight.mode === 'show' ? 'primary' : ''}`} onClick={() => m.act({ type: 'spotlightMode', mode: 'back' })}>Turn face down</button>}
          </div>
          <Gallery key={s.game} game={s.game} kind="card" library={m.library} selected={spotlight.mode === 'show' ? spotlight.card?.id : undefined} onPick={(card) => m.act({ type: 'spotlight', card })} />
        </section>
        </>}
      </fieldset>
      {view === 'match' && <Addresses game={s.game} />}
      <footer>
        <Credit />
        <p>TCG Stream Kit was created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games. Riot Games does not endorse or sponsor this project.</p>
        <p>Unofficial fan project. Cards and artwork belong to Riot Games, Legend Story Studios, Wizards of the Coast, Takara Tomy, Nintendo/Creatures/GAME FREAK, Bandai, Eiichiro Oda/Shueisha/Toei Animation, SOTSU/SUNRISE, MARVEL, JASON/CardFun, Disney, Ravensburger and Studio Dice/SHUEISHA, TV TOKYO, KONAMI.</p>
      </footer>
      <Confirm ask={ask} enabled={m.operator} onClose={() => setAsk(null)} />
      <dialog ref={dialog} onClose={() => setPicking(null)} aria-label="Choose a card">
        {picking && (
          <>
            <div className="spot-head"><h2>{picking.slot === 'characters' ? character : `Battlefield ${picking.index + 1}`} for {s.names[picking.seat]}</h2><button className="btn" onClick={() => setPicking(null)}>Close</button></div>
            {!m.operator && <p className="error" role="alert">Disconnected, reconnecting…</p>}
            <fieldset disabled={!m.operator}>
            <Gallery game={s.game} kind={picking.slot === 'battlefields' ? 'battlefield' : character === KEY_CARD ? 'card' : 'character'} library={m.library} selected={(picking.slot === 'characters' ? board.characters[picking.seat] : board.battlefields[picking.seat][picking.index])?.id}
              onPick={(card) => { m.act({ type: 'setCard', ...picking, card }); setPicking(null); }} />
            </fieldset>
          </>
        )}
      </dialog>
    </main>
  );
}