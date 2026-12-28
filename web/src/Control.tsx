import { useEffect, useRef, useState, type FormEvent } from 'react';
import { FORMATS, KEY_CARD } from '../../shared/formats.ts';
import { GAMES, GAME_IDS, MAX_LOGOS, WAITING_TITLES, starts, table, type CardRef, type GameId, type MatchState, type Motion } from '../../shared/game.ts';
import { ColorFilter } from './ColorFilter.tsx';
import { Credit } from './Credit.tsx';
import { fitLogo } from './logo.ts';
import { listVideos, saveMotion, upload, useMatch } from './useMatch.ts';

type Match = ReturnType<typeof useMatch>;
type Kind = 'character' | 'battlefield' | 'card';
type Slot = 'characters' | 'battlefields';
interface Pick { slot: Slot; seat: number; index: number }
type Found = CardRef & { detail: string };

/** Text input that saves when you finish typing, not on every letter. */
function Field({ label, value, onSave, number }: { label: string; value: string | number; onSave: (v: string) => void; number?: boolean }) {
  const [draft, setDraft] = useState(String(value));
  const latest = useRef(value);
  latest.current = value;
  const input = useRef<HTMLInputElement>(null);
  const typing = useRef(false);
  // Changes from phones or other laptops must not overwrite what is being typed.
  useEffect(() => { if (!typing.current) setDraft(String(value)); }, [value]);
  useEffect(() => { if (number && !typing.current && document.activeElement === input.current) input.current?.select(); }, [draft, number]);
  // If the message is lost or rejected, the field goes back to the real value.
  const check = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(check.current), []);
  const save = () => { typing.current = false; if (draft !== String(value)) { if (number && !/^\d+$/.test(draft)) return setDraft(String(value)); onSave(draft); clearTimeout(check.current); check.current = setTimeout(() => typing.current || setDraft(String(latest.current)), 1500); } };
  return (
    <label className="field"><span>{label}</span>
      <input ref={input} value={draft} inputMode={number ? 'numeric' : undefined} autoComplete="off" spellCheck={false} enterKeyHint="done"
        // Numbers and default names are always replaced as a whole, so there is no need to clear them first.
        onFocus={(e) => { if (number || /^Player \d$/.test(draft)) e.target.select(); }}
        onChange={(e) => { typing.current = true; clearTimeout(check.current); setDraft(e.target.value); }} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
    </label>
  );
}

function Stepper({ label, value, onSet, onAdd }: { label: string; value: number; onSet: (n: number) => void; onAdd: (d: 1 | -1) => void }) {
  return (
    <div className="stepper"><span aria-hidden>{label}</span>
      <button onClick={() => onAdd(-1)} disabled={value <= 0} aria-label={`Decrease ${label}`}>−</button>
      <Field label={label} number value={value} onSave={(v) => onSet(Number(v))} />
      <button onClick={() => onAdd(1)} aria-label={`Increase ${label}`}>+</button>
    </div>
  );
}

/** The gallery uses small images; full images are only fetched for the stream. */
const thumb = (src: string) => (src.startsWith('/img/card/') ? `${src}?s=1` : src);

function useCards(game: GameId, kind: Kind, query: string, colors: string, version: number) {
  const [result, set] = useState<{ cards: Found[]; error: string; loading: boolean }>({ cards: [], error: '', loading: true });
  useEffect(() => {
    const abort = new AbortController();
    // Old results are dropped so the operator cannot click the wrong card while a search is running.
    set({ cards: [], error: '', loading: true });
    const t = setTimeout(() => {
      // The plain card search covers the whole catalog; battlefields and legends can be spotlighted too.
      const params = new URLSearchParams({ q: query, ...(kind === 'card' ? {} : { kind }), ...(colors && { colors }) });
      fetch(`/api/cards/${game}?${params}`, { signal: abort.signal })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
        .then((cards) => set({ cards, error: '', loading: false }))
        .catch(() => abort.signal.aborted || set({ cards: [], error: game === 'mtg' ? 'Could not load cards. Check the internet connection on the laptop, then change the search.' : 'Could not load cards. Change the search to try again.', loading: false }));
    }, game === 'mtg' ? 450 : 150);
    return () => { clearTimeout(t); abort.abort(); };
  }, [game, kind, query, colors, version]);
  return result;
}

function Uploader({ game, kind, replace, onDone }: { game: GameId; kind: Kind; replace: Found | null; onDone: (c: Found) => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  // The form sits below the gallery, so it can be off screen when "Replace image" is pressed.
  useEffect(() => { if (replace) form.current?.scrollIntoView({ block: 'center' }); }, [replace]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const f = file.current?.files?.[0];
    if (!f) return setError('Choose an image file first.');
    if (busy) return;
    setBusy(true);
    try {
      const card = await upload({ game, kind, name: replace?.name ?? name, ...(replace ? { replaces: replace.id } : {}) }, f);
      setName(''); setError(''); file.current!.value = '';
      onDone(card);
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  return (
    <form ref={form} className="uploader" onSubmit={submit}>
      {replace ? <p>Replace the image of <b>{replace.name}</b></p> : <input required placeholder="New card name…" autoComplete="off" aria-label="New card name" value={name} onChange={(e) => setName(e.target.value)} />}
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" aria-label="Image file" />
      <button className="btn" disabled={busy}>{busy ? 'Uploading…' : 'Upload image'}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

function Gallery({ game, kind, library, onPick, selected }: { game: GameId; kind: Kind; library: number; onPick: (c: Found) => void; selected?: string }) {
  const [query, setQuery] = useState('');
  const [colors, setColors] = useState<string[]>([]);
  // Battlefields and FAB heroes have no colour.
  const colored = kind === 'card' || (kind === 'character' && game !== 'fab');
  const [replace, setReplace] = useState<Found | null>(null);
  const [editing, setEditing] = useState(false);
  const { cards, error, loading } = useCards(game, kind, query, colors.join(','), library);
  // Reprints and different Leaders can share a name.
  const names = cards.map((c) => c.name);
  const empty = error || (loading ? 'Searching…' : game === 'mtg' && query.trim().length < 2 && !colors.length ? 'Type at least 2 letters of a card name, or pick a colour.' : 'No matching cards.');
  return (
    <div className="gallery">
      <input type="search" placeholder="Search card name…" autoComplete="off" spellCheck={false} enterKeyHint="search" aria-label="Search card name" value={query} onChange={(e) => setQuery(e.target.value)} />
      {colored && <ColorFilter game={game} selected={colors} onChange={setColors} />}
      {cards.length === 0 ? <p className="muted" role="status">{empty}</p> : (
        <ul className={`cards ${kind}`}>
          {cards.map((c) => (
            <li key={c.id} className={c.id === selected ? 'selected' : ''}>
              <button onClick={() => onPick(c)} title={c.detail} aria-pressed={c.id === selected}>
                {c.image ? <img loading="lazy" decoding="async" src={thumb(c.image)} alt="" /> : <span className="noimg">No image yet</span>}
                <span>{c.name}</span>
                {names.filter((n) => n === c.name).length > 1 && <small>{c.detail}</small>}
              </button>
              {editing && game !== 'mtg' && <button className="link" onClick={() => setReplace(c)}>Replace image</button>}
            </li>
          ))}
        </ul>
      )}
      {kind === 'card' && cards.length >= 60 && <p className="hint">Only the first 60 cards are shown. Type part of a name to narrow the list.</p>}
      <details open={editing} onToggle={(e) => { setEditing(e.currentTarget.open); if (!e.currentTarget.open) setReplace(null); }}>
        <summary>Upload your own image</summary>
        {game !== 'mtg' && !replace && <p className="hint">Enter a name for a new card, or press "Replace image" under an existing card.</p>}
        <Uploader key={replace?.id ?? 'new'} game={game} kind={kind} replace={replace} onDone={(c) => { if (replace) { setEditing(false); setReplace(null); } else onPick(c); }} />
      </details>
    </div>
  );
}

function PlayerPanel({ m, s, side, pick }: { m: Match; s: MatchState; side: number; pick: (p: Pick) => void }) {
  const g = GAMES[s.game];
  const { board: b, character, seatsOf } = table(s);
  const score = (delta: number) => m.act({ type: 'score', game: s.game, side, delta });
  const steps = g.hold ? [-5, -1, 1, 5] : [-1, 1];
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
      <div className="big-score">
        <Field label={g.counter} number value={b.scores[side]} onSave={(v) => m.act({ type: 'setScore', game: s.game, side, value: Number(v) })} />
        <div className={steps.length > 2 ? 'four' : ''}>{steps.map((d) => <button key={d} onClick={() => score(d)}>{d > 0 ? `+${d}` : `−${-d}`}</button>)}</div>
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

interface Ask { title: string; text: string; yes: string; run: () => void }

/** Only for actions that erase match data; Undo is enough for the rest. */
function Confirm({ ask, enabled, onClose }: { ask: Ask | null; enabled: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (ask) ref.current?.showModal(); else ref.current?.close(); }, [ask]);
  return (
    <dialog ref={ref} className="confirm" onClose={onClose} aria-labelledby="confirm-title" aria-describedby="confirm-text">
      {ask && (
        <>
          <h2 id="confirm-title">{ask.title}</h2>
          <p id="confirm-text">{ask.text}</p>
          <div className="row">
            <button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn primary" disabled={!enabled} onClick={() => { ask.run(); onClose(); }}>{ask.yes}</button>
          </div>
        </>
      )}
    </dialog>
  );
}

function Login({ m }: { m: Match }) {
  const [pin, setPin] = useState('');
  return (
    <main className="login">
      <form onSubmit={(e) => { e.preventDefault(); m.login(pin); }}>
        <h1>Operator</h1>
        <p>The PIN is shown in the terminal window on the server laptop.</p>
        <input autoFocus inputMode="numeric" autoComplete="off" aria-label="PIN" value={pin} onChange={(e) => setPin(e.target.value)} />
        <button className="btn primary" disabled={!m.online || !pin}>Sign in</button>
        <p className="error" role="alert">{m.online ? m.message : 'Connecting to the server…'}</p>
      </form>
    </main>
  );
}

function BackUpload({ game }: { game: GameId }) {
  const [note, setNote] = useState('');
  const send = async (f?: File) => {
    if (!f) return;
    try { await upload({ game, kind: 'back', name: `${GAMES[game].label} card back` }, f); setNote('Saved and now used on the overlay.'); } catch (err) { setNote((err as Error).message); }
  };
  return (
    <details>
      <summary>Replace the {GAMES[game].label} card back</summary>
      <input type="file" aria-label="Card back image" accept="image/png,image/jpeg,image/webp" onChange={(e) => send(e.target.files?.[0])} />
      <p role="status">{note}</p>
    </details>
  );
}

/** Refuses files the stream could not play, before a long upload. */
const playable = (file: File) => new Promise<boolean>((done) => {
  const video = document.createElement('video');
  const url = URL.createObjectURL(file);
  const end = (ok: boolean) => { clearTimeout(timer); URL.revokeObjectURL(url); done(ok); };
  const timer = setTimeout(() => end(false), 15_000);
  video.muted = true;
  video.preload = 'auto';
  video.onloadeddata = () => end(video.videoWidth > 0);
  video.onerror = () => end(false);
  video.src = url;
});

function HeroVideo({ game, card, label, player, video, onPick }: { game: GameId; card: CardRef | null; label: string; player: string; video: Motion | null; onPick: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const url = video?.url;
  const [focus, setFocus] = useState(video?.focus ?? 50);
  const moving = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => { if (video) setFocus(video.focus); }, [video?.url, video?.focus]);
  useEffect(() => () => clearTimeout(moving.current), []);
  const move = (value: number) => {
    setFocus(value);
    clearTimeout(moving.current);
    moving.current = setTimeout(() => { saveMotion(game, card!.id, { focus: value }).then(() => setError(''), (err) => setError((err as Error).message)); }, 200);
  };
  const [open, setOpen] = useState(false);
  const save = async (change: File | { file: string } | null) => {
    if (!card || busy) return;
    setBusy(true); setError('');
    try {
      if (change instanceof File && !(await playable(change))) throw new Error('This video cannot be played here. Use an MP4 (H.264) or WebM file.');
      await saveMotion(game, card.id, change);
      setOpen(false);
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="slot" role="group" aria-label={`Waiting screen, ${player}`}>
      {url ? <video src={`${url}#t=0.1`} muted playsInline preload="metadata" /> : card?.image ? <img src={thumb(card.image)} alt="" /> : <span className="noimg" />}
      <div><small>{player}</small><b>{card?.name ?? `No ${label.toLowerCase()} yet`}</b>{card && <small role="status">{video ? `Video: ${video.file}` : 'Animated card art'}</small>}</div>
      <span className="slot-act">
        {url && <button className="link" disabled={busy} onClick={() => save(null)}>Remove video</button>}
        <button className="btn" onClick={() => { setError(''); if (card) setOpen(true); else onPick(); }}>{!card ? 'Choose' : url ? 'Change video' : 'Add video'}</button>
      </span>
      {url && <label className="focus"><span>Hero position in the video</span><input type="range" min={0} max={100} value={focus} onChange={(e) => move(Number(e.target.value))} /></label>}
      {error && !open && <p className="error" role="alert">{error}</p>}
      {open && card && <VideoPicker name={card.name} current={video?.file} busy={busy} error={error} onSave={save} onClose={() => setOpen(false)} />}
    </div>
  );
}

function VideoPicker({ name, current, busy, error, onSave, onClose }: { name: string; current?: string; busy: boolean; error: string; onSave: (v: File | { file: string }) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [list, setList] = useState<{ folder: string; files: string[] } | null>(null);
  const [failed, setFailed] = useState('');
  const [query, setQuery] = useState('');
  const load = () => { listVideos().then((l) => { setList(l); setFailed(''); }, (err) => setFailed((err as Error).message)); };
  useEffect(() => {
    ref.current?.showModal();
    load();
    // Files copied into the folder show up as soon as the operator comes back to this window.
    addEventListener('focus', load);
    return () => removeEventListener('focus', load);
  }, []);
  // Files that look like this hero come first.
  const words = name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3);
  const likely = (f: string) => words.some((w) => f.toLowerCase().includes(w));
  const files = (list?.files ?? []).filter((f) => f.toLowerCase().includes(query.trim().toLowerCase())).sort((a, b) => Number(likely(b)) - Number(likely(a)));
  return (
    <dialog ref={ref} className="videos" onClose={onClose} aria-labelledby="videos-title">
      <div className="spot-head"><h2 id="videos-title">Video for {name}</h2><button className="btn" onClick={onClose}>Close</button></div>
      <h3>From this computer</h3>
      <label className={`btn primary pick ${busy ? 'off' : ''}`}>{busy ? 'Working…' : 'Upload a video'}<input type="file" disabled={busy} accept="video/mp4,video/webm" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onSave(f); }} /></label>
      {(error || failed) && <p className="error" role="alert">{error || failed}</p>}
      <h3>From your video folder</h3>
      {list && list.files.length > 6 && <input type="search" placeholder="Search file name…" autoComplete="off" aria-label="Search file name" value={query} onChange={(e) => setQuery(e.target.value)} />}
      {list && (files.length
        ? <ul>{files.map((f) => <li key={f}><button className="btn" disabled={busy} aria-pressed={f === current} onClick={() => onSave({ file: f })}>{f}</button></li>)}</ul>
        : <p className="muted">{list.files.length ? 'No matching videos.' : 'No videos yet.'}</p>)}
      {list && <p className="hint">Uploads are kept in this folder. You can also copy MP4 or WebM files there yourself, on the server laptop: <code>{list.folder}</code></p>}
    </dialog>
  );
}

function WaitingPanel({ m, s, pick }: { m: Match; s: MatchState; pick: (p: Pick) => void }) {
  const { board, sides, seatsOf, character } = table(s);
  const { on, title } = s.waiting;
  return (
    <section className="panel" id="waiting">
      <div className="spot-head">
        <h2>Waiting screen</h2>
        <span role="status">{on ? 'On stream now. It covers the table camera.' : 'Off. The match is on stream.'}</span>
        <button className="btn primary" aria-pressed={on} onClick={() => m.act({ type: 'waiting', on: !on })}>{on ? 'Back to the match' : 'Show waiting screen'}</button>
      </div>
      <div className="wait-title">
        <Field label="Headline" value={title} onSave={(v) => m.act({ type: 'waiting', title: v })} />
        <div className="row" role="group" aria-label="Headline presets">{WAITING_TITLES.map((t) => <button key={t} className="btn" aria-pressed={t === title} onClick={() => m.act({ type: 'waiting', title: t })}>{t}</button>)}</div>
      </div>
      <div className="wait-heroes">
        {Array.from({ length: sides }, (_, side) => seatsOf(side)).flat().map((seat) => {
          const card = board.characters[seat];
          return <HeroVideo key={`${s.game}${seat}${card?.id}`} game={s.game} card={card} label={character} player={s.names[seat] || `Player ${seat + 1}`} video={m.motions[seat] ?? null} onPick={() => pick({ slot: 'characters', seat, index: 0 })} />;
        })}
      </div>
      <p className="hint">Names, round, round wins and logos come from the panels above. A video (MP4 or WebM, no sound) stays with its card, so you choose it once. <a href="/waiting" target="_blank">Preview</a></p>
    </section>
  );
}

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
  const [logoError, setLogoError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (picking) { dialog.current?.showModal(); if (matchMedia('(pointer: fine)').matches) dialog.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus(); } else dialog.current?.close(); }, [picking]);
  // Another laptop switched the game, so any open dialog no longer applies.
  useEffect(() => { setPicking(null); setAsk(null); }, [s?.game, s && s.boards[s.game].format]);
  // Keep the panel visible during short disconnects; the PIN screen is only for people who have not signed in.
  const [entered, setEntered] = useState(false);
  useEffect(() => { if (m.operator) setEntered(true); else if (m.online && m.message) setEntered(false); }, [m.operator, m.online, m.message]);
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
  const changeFormat = (id: string) => {
    const run = () => m.act({ type: 'setFormat', format: id });
    if (!played && board.scores.slice(0, sides).every((n, i) => n === starts(s.game, board)[i])) return run();
    setAsk({ title: 'Change format?', text: 'The score goes back to its starting value and game wins go back to 0.', yes: 'Change format', run });
  };
  const newMatch = () => setAsk({
    title: 'Start a new match?', text: 'Player names, score, cards, game wins and round wins are cleared. The format, event and logos stay.',
    yes: 'Start new match', run: () => m.act({ type: 'newMatch' }),
  });
  const sendLogos = async (files: File[]) => {
    setLogoError('');
    try { for (const f of files) await upload({ kind: 'logo' }, await fitLogo(f)); } catch (err) { setLogoError((err as Error).message); }
  };
  return (
    <main className="control" data-game={s.game}>
      <header>
        <div className="tabs" role="group" aria-label="Game">
          {GAME_IDS.map((id) => <button key={id} aria-pressed={id === s.game} onClick={() => changeGame(id)}>{GAMES[id].label}</button>)}
        </div>
        <div className="bar">
          <nav aria-label="Jump to section">
            {Array.from({ length: sides }, (_, side) => <a key={side} href={`#p${side + 1}`} aria-label={`P${side + 1}, ${format.team ? 'team' : 'player'} ${side + 1}`}>P{side + 1}</a>)}
            <a href="#match" aria-label="Match settings">Match</a>
            <a href="#waiting" aria-label="Waiting screen">Waiting</a>
            <a href="#cards" onClick={focusSearch} aria-label="Card spotlight">Cards</a>
          </nav>
          <button className="btn" onClick={m.undo} disabled={!m.canUndo || !m.operator}>Undo</button>
          <span className={`conn ${m.online ? '' : 'off'}`} role="status">{m.online ? 'Connected' : 'Disconnected, reconnecting…'}</span>
        </div>
      </header>
      <fieldset disabled={!m.operator}>
        <div className={`grid n${sides}`}>
          {Array.from({ length: sides }, (_, side) => <PlayerPanel key={`${s.game}-${side}`} m={m} s={s} side={side} pick={setPicking} />)}
          <section className="panel match" id="match">
            <h2>Match</h2>
            <label className="field"><span>Format</span>
              <select value={format.id} onChange={(e) => changeFormat(e.target.value)}>
                {FORMATS[s.game].map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
              </select>
            </label>
            {!format.team && (
              <label className="field"><span>Players</span>
                <select value={board.players} onChange={(e) => m.act({ type: 'setNumber', field: 'players', value: Number(e.target.value) })}>{[2, 3, 4].map((n) => <option key={n}>{n}</option>)}</select>
              </label>
            )}
            <Field label="Event name" value={s.eventName} onSave={(value) => m.act({ type: 'setText', field: 'eventName', value })} />
            <Field label="Round label" value={s.roundLabel} onSave={(value) => m.act({ type: 'setText', field: 'roundLabel', value })} />
            <Field label="Games to win (Bo3 = 2)" number value={board.winsNeeded} onSave={(v) => m.act({ type: 'setNumber', field: 'winsNeeded', value: Number(v) })} />
            {g.target
              ? <Field label="Points to win" number value={board.target} onSave={(v) => m.act({ type: 'setNumber', field: 'target', value: Number(v) })} />
              : <Field label={s.game === 'one-piece' ? 'Starting life without a Leader' : `Starting ${g.counter.toLowerCase()} (applies on reset)`} number value={board.start} onSave={(v) => m.act({ type: 'setNumber', field: 'start', value: Number(v) })} />}
            <div className="row">
              <button className="btn" onClick={() => m.act({ type: 'resetScores' })}>Reset {g.counter.toLowerCase()}</button>
              {sides === 2 && <button className="btn" onClick={() => m.act({ type: 'swapSides' })}>Swap sides</button>}
              <button className="btn" onClick={newMatch}>New match</button>
            </div>
            <div className="logos">
              <label className="field"><span>Store and sponsor logos ({s.logos.length}/{MAX_LOGOS})</span>
                <input type="file" multiple disabled={s.logos.length >= MAX_LOGOS} accept="image/png,image/jpeg,image/webp" onChange={(e) => { const input = e.target; void sendLogos([...(input.files ?? [])]).then(() => { input.value = ''; }); }} />
              </label>
              {s.logos.length > 0 && (
                <ul>{s.logos.map((url, i) => <li key={url}><img src={url} alt={`Logo ${i + 1}`} /><button className="link" aria-label={`Remove logo ${i + 1}`} onClick={() => m.act({ type: 'removeLogo', url })}>Remove</button></li>)}</ul>
              )}
            </div>
            <BackUpload key={s.game} game={s.game} />
            {logoError && <p className="error" role="alert">{logoError}</p>}
          </section>
        </div>
        <p className="hint">Win game: +1 game win and the score resets. Win round: +1 round win and game wins go back to 0. You can type directly into any number.</p>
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
      </fieldset>
      <Addresses game={s.game} />
      <footer>
        <Credit />
        <p>TCG Stream Kit was created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games. Riot Games does not endorse or sponsor this project.</p>
        <p>Unofficial fan project. Cards and artwork belong to Riot Games, Legend Story Studios, Wizards of the Coast, Takara Tomy, Nintendo/Creatures/GAME FREAK, Bandai, Eiichiro Oda/Shueisha/Toei Animation, SOTSU/SUNRISE, MARVEL and JASON/CardFun.</p>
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
