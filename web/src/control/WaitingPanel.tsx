import { useEffect, useRef, useState } from 'react';
import { WAITING_TITLES, table, type CardRef, type GameId, type MatchState, type Motion } from '../../../shared/game.ts';
import { listVideos, saveMotion } from '../useMatch.ts';
import { Field, thumb, type Match, type Pick } from './fields.tsx';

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

export function WaitingPanel({ m, s, pick }: { m: Match; s: MatchState; pick: (p: Pick) => void }) {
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
