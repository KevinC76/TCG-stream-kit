import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { GameId } from '../../../shared/game.ts';
import { ColorFilter } from '../ColorFilter.tsx';
import { upload } from '../useMatch.ts';
import { thumb, type Found, type Kind } from './fields.tsx';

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

export function Gallery({ game, kind, library, onPick, selected }: { game: GameId; kind: Kind; library: number; onPick: (c: Found) => void; selected?: string }) {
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
