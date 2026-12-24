import { useEffect, useRef, useState, type FormEvent } from 'react';
import { GAMES, GAME_IDS, type CardRef, type GameId, type MatchState, type Side } from '../../shared/game.ts';
import { upload, useMatch } from './useMatch.ts';

type Match = ReturnType<typeof useMatch>;
type Kind = 'character' | 'battlefield' | 'card';
type Found = CardRef & { detail: string };

/** Input teks yang mengirim saat selesai diketik, bukan tiap huruf. */
function Field({ label, value, onSave, number }: { label: string; value: string | number; onSave: (v: string) => void; number?: boolean }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const save = () => { if (draft !== String(value)) { if (number && !/^\d+$/.test(draft)) return setDraft(String(value)); onSave(draft); } };
  return (
    <label className="field"><span>{label}</span>
      <input value={draft} inputMode={number ? 'numeric' : undefined} onChange={(e) => setDraft(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
    </label>
  );
}

function Stepper({ label, value, onSet }: { label: string; value: number; onSet: (n: number) => void }) {
  return (
    <div className="stepper"><span aria-hidden>{label}</span>
      <button onClick={() => onSet(value - 1)} disabled={value <= 0} aria-label={`Kurangi ${label}`}>−</button>
      <Field label={label} number value={value} onSave={(v) => onSet(Number(v))} />
      <button onClick={() => onSet(value + 1)} aria-label={`Tambah ${label}`}>+</button>
    </div>
  );
}

/** Galeri memakai gambar kecil; gambar penuh hanya diambil untuk stream. */
const thumb = (src: string) => (src.startsWith('/img/card/') ? `${src}?s=1` : src);

function useCards(game: GameId, kind: Kind, query: string, version: number) {
  const [result, set] = useState<{ cards: Found[]; error: string; loading: boolean }>({ cards: [], error: '', loading: true });
  useEffect(() => {
    const abort = new AbortController();
    // Hasil lama dibuang supaya operator tidak mengklik kartu yang salah saat pencarian berjalan.
    set({ cards: [], error: '', loading: true });
    const t = setTimeout(() => {
      // Kartu biasa mencari di seluruh katalog; battlefield dan legend ikut bisa di-spotlight.
      const params = new URLSearchParams({ q: query, ...(kind === 'card' ? {} : { kind }) });
      fetch(`/api/cards/${game}?${params}`, { signal: abort.signal })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
        .then((cards) => set({ cards, error: '', loading: false }))
        .catch(() => abort.signal.aborted || set({ cards: [], error: 'Daftar kartu tidak bisa dimuat.', loading: false }));
    }, game === 'mtg' ? 450 : 150);
    return () => { clearTimeout(t); abort.abort(); };
  }, [game, kind, query, version]);
  return result;
}

function Uploader({ game, kind, replace, onDone }: { game: GameId; kind: Kind; replace: Found | null; onDone: (c: Found) => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const f = file.current?.files?.[0];
    if (!f) return setError('Pilih file gambar dulu.');
    try {
      const card = await upload({ game, kind, name: replace?.name ?? name, ...(replace ? { replaces: replace.id } : {}) }, f);
      setName(''); setError(''); file.current!.value = '';
      onDone(card);
    } catch (err) { setError((err as Error).message); }
  };
  return (
    <form className="uploader" onSubmit={submit}>
      {replace ? <p>Ganti gambar <b>{replace.name}</b></p> : <input required placeholder="Nama kartu baru" aria-label="Nama kartu baru" value={name} onChange={(e) => setName(e.target.value)} />}
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" aria-label="File gambar" />
      <button className="btn">Upload gambar</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

function Gallery({ game, kind, onPick, selected }: { game: GameId; kind: Kind; onPick: (c: Found) => void; selected?: string }) {
  const [query, setQuery] = useState('');
  const [version, setVersion] = useState(0);
  const [replace, setReplace] = useState<Found | null>(null);
  const { cards, error, loading } = useCards(game, kind, query, version);
  const empty = error || (loading ? 'Mencari…' : game === 'mtg' && query.trim().length < 2 ? 'Ketik minimal 2 huruf nama kartu.' : 'Tidak ada kartu yang cocok.');
  return (
    <div className="gallery">
      <input type="search" placeholder="Cari nama kartu" aria-label="Cari nama kartu" value={query} onChange={(e) => setQuery(e.target.value)} />
      {cards.length === 0 ? <p className="muted">{empty}</p> : (
        <ul className={`cards ${kind}`}>
          {cards.map((c) => (
            <li key={c.id} className={c.id === selected ? 'selected' : ''}>
              <button onClick={() => onPick(c)} title={c.detail}>
                {c.image ? <img loading="lazy" decoding="async" src={thumb(c.image)} alt="" /> : <span className="noimg">Belum ada gambar</span>}
                <span>{c.name}</span>
              </button>
              {game !== 'mtg' && <button className="link" onClick={() => setReplace(c)}>Ganti gambar</button>}
            </li>
          ))}
        </ul>
      )}
      <details open={replace !== null} onToggle={(e) => !e.currentTarget.open && setReplace(null)}>
        <summary>Upload gambar sendiri</summary>
        <Uploader key={replace?.id ?? 'new'} game={game} kind={kind} replace={replace} onDone={(c) => { setReplace(null); setVersion((v) => v + 1); onPick(c); }} />
      </details>
    </div>
  );
}

function PlayerPanel({ m, s, side, pick }: { m: Match; s: MatchState; side: Side; pick: (slot: 'characters' | 'battlefields', side: Side) => void }) {
  const g = GAMES[s.game];
  const b = s.boards[s.game];
  const score = (delta: number) => m.act({ type: 'score', game: s.game, side, delta });
  const steps = s.game === 'fab' || s.game === 'mtg' ? [-5, -1, 1, 5] : [-1, 1];
  const slot = (key: 'characters' | 'battlefields', label: string) => {
    const card = b[key][side];
    return (
      <div className="slot">
        {card?.image ? <img src={thumb(card.image)} alt="" /> : <span className="noimg" />}
        <div><small>{label}</small><b>{card?.name ?? 'Belum dipilih'}</b></div>
        <button className="btn" onClick={() => pick(key, side)}>{card ? 'Ganti' : 'Pilih'}</button>
        {card && <button className="link" onClick={() => m.act({ type: 'setCard', slot: key, side, card: null })}>Kosongkan</button>}
      </div>
    );
  };
  return (
    <section className="panel player">
      <Field label={`Nama pemain ${side + 1}`} value={s.names[side]} onSave={(name) => m.act({ type: 'setName', side, name })} />
      <div className="big-score">
        <Field label={g.counter} number value={b.scores[side]} onSave={(v) => m.act({ type: 'setScore', side, value: Number(v) })} />
        <div>{steps.map((d) => <button key={d} onClick={() => score(d)}>{d > 0 ? `+${d}` : `−${-d}`}</button>)}</div>
      </div>
      {g.character && slot('characters', g.character)}
      {g.battlefield && slot('battlefields', 'Battlefield')}
      <Stepper label="Game wins" value={s.gameWins[side]} onSet={(value) => m.act({ type: 'setWins', field: 'gameWins', side, value })} />
      <Stepper label="Round wins" value={s.roundWins[side]} onSet={(value) => m.act({ type: 'setWins', field: 'roundWins', side, value })} />
      <div className="row">
        <button className="btn primary" onClick={() => m.act({ type: 'winGame', side })}>Menang game</button>
        <button className="btn" onClick={() => m.act({ type: 'winRound', side })}>Menang ronde</button>
      </div>
      <p className="hint">Menang game: +1 game win, skor kembali ke awal. Menang ronde: +1 round win, game wins kembali ke 0. Kedua angka bisa diketik langsung.</p>
    </section>
  );
}

function Login({ m }: { m: Match }) {
  const [pin, setPin] = useState('');
  return (
    <main className="login">
      <form onSubmit={(e) => { e.preventDefault(); m.login(pin); }}>
        <h1>Operator</h1>
        <p>PIN tertulis di jendela terminal laptop server.</p>
        <input autoFocus inputMode="numeric" autoComplete="off" aria-label="PIN" value={pin} onChange={(e) => setPin(e.target.value)} />
        <button className="btn primary" disabled={!m.online || !pin}>Masuk</button>
        <p className="error" role="alert">{m.online ? m.message : 'Menyambung ke server…'}</p>
      </form>
    </main>
  );
}

function Addresses({ game }: { game: GameId }) {
  const [info, set] = useState<{ addresses: string[]; port: number } | null>(null);
  useEffect(() => { fetch('/api/info').then((r) => r.json()).then(set, () => {}); }, []);
  if (!info) return null;
  const hosts = info.addresses.length ? info.addresses : ['localhost'];
  return (
    <section className="panel">
      <h2>Alamat</h2>
      <dl className="addr">
        <dt>Skor di HP (Wi-Fi yang sama)</dt>{hosts.map((h) => <dd key={h}>http://{h}:{info.port}/score/{game}</dd>)}
        <dt>OBS di laptop ini</dt><dd>http://localhost:{info.port}/overlay</dd>
      </dl>
    </section>
  );
}

export function Control() {
  const m = useMatch();
  const s = m.state;
  const [picking, setPicking] = useState<{ slot: 'characters' | 'battlefields'; side: Side } | null>(null);
  const [logoError, setLogoError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (picking) dialog.current?.showModal(); else dialog.current?.close(); }, [picking]);
  // Tetap tampilkan panel saat koneksi terputus sebentar; layar PIN hanya untuk yang belum pernah masuk.
  const [entered, setEntered] = useState(false);
  useEffect(() => { if (m.operator) setEntered(true); else if (m.online && m.message) setEntered(false); }, [m.operator, m.online, m.message]);
  if (!s || !entered) return <Login m={m} />;

  const g = GAMES[s.game];
  const board = s.boards[s.game];
  const { spotlight } = s;
  const sendLogo = async (f?: File) => {
    if (!f) return;
    try { m.act({ type: 'setLogo', url: (await upload({ kind: 'logo' }, f)).url }); setLogoError(''); } catch (err) { setLogoError((err as Error).message); }
  };
  return (
    <main className="control" data-game={s.game}>
      <header>
        <div className="tabs" role="group" aria-label="Permainan">
          {GAME_IDS.map((id) => <button key={id} aria-pressed={id === s.game} onClick={() => m.act({ type: 'setGame', game: id })}>{GAMES[id].label}</button>)}
        </div>
        <button className="btn" onClick={m.undo} disabled={!m.canUndo}>Undo</button>
        <span className={`conn ${m.online ? '' : 'off'}`} role="status">{m.online ? 'Tersambung' : 'Terputus, menyambung lagi…'}</span>
      </header>
      <fieldset disabled={!m.operator}>
        <div className="grid">
          <PlayerPanel m={m} s={s} side={0} pick={(slot, side) => setPicking({ slot, side })} />
          <PlayerPanel m={m} s={s} side={1} pick={(slot, side) => setPicking({ slot, side })} />
          <section className="panel match">
            <h2>Pertandingan</h2>
            <Field label="Nama event" value={s.eventName} onSave={(value) => m.act({ type: 'setText', field: 'eventName', value })} />
            <Field label="Label ronde" value={s.roundLabel} onSave={(value) => m.act({ type: 'setText', field: 'roundLabel', value })} />
            <Field label="Game untuk menang (Bo3 = 2)" number value={s.winsNeeded} onSave={(v) => m.act({ type: 'setNumber', field: 'winsNeeded', value: Number(v) })} />
            {s.game === 'riftbound'
              ? <Field label="Target poin" number value={s.target} onSave={(v) => m.act({ type: 'setNumber', field: 'target', value: Number(v) })} />
              : <Field label={`${g.counter} awal${s.game === 'mtg' ? ' (Commander = 40)' : ''}`} number value={board.start} onSave={(v) => m.act({ type: 'setNumber', field: 'start', value: Number(v) })} />}
            <div className="row">
              <button className="btn" onClick={() => m.act({ type: 'resetScores' })}>Reset {g.counter.toLowerCase()}</button>
              <button className="btn" onClick={() => m.act({ type: 'swapSides' })}>Tukar sisi</button>
              <button className="btn" onClick={() => m.act({ type: 'newMatch' })}>Pertandingan baru</button>
            </div>
            <label className="field"><span>Logo toko</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => sendLogo(e.target.files?.[0])} /></label>
            {s.logo && <button className="link" onClick={() => m.act({ type: 'setLogo', url: null })}>Hapus logo</button>}
            {logoError && <p className="error" role="alert">{logoError}</p>}
          </section>
        </div>
        <section className="panel">
          <div className="spot-head">
            <h2>Spotlight kartu</h2>
            <span>{spotlight.card ? `${spotlight.card.name}: ${spotlight.visible ? 'sedang tampil' : 'disembunyikan'}` : 'Klik kartu untuk menampilkannya di stream'}</span>
            {spotlight.card && <button className="btn primary" onClick={() => m.act({ type: 'spotlightVisible', visible: !spotlight.visible })}>{spotlight.visible ? 'Sembunyikan' : 'Tampilkan lagi'}</button>}
          </div>
          <Gallery key={s.game} game={s.game} kind="card" selected={spotlight.visible ? spotlight.card?.id : undefined} onPick={(card) => m.act({ type: 'spotlight', card })} />
        </section>
      </fieldset>
      <Addresses game={s.game} />
      <footer>
        <p>TCG Stream Kit was created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games. Riot Games does not endorse or sponsor this project.</p>
        <p>Proyek penggemar tidak resmi. Kartu dan artwork adalah milik Riot Games, Legend Story Studios, Wizards of the Coast, dan Takara Tomy.</p>
      </footer>
      <dialog ref={dialog} onClose={() => setPicking(null)} aria-label="Pilih kartu">
        {picking && (
          <>
            <div className="spot-head"><h2>{picking.slot === 'characters' ? g.character : 'Battlefield'} untuk {s.names[picking.side]}</h2><button className="btn" onClick={() => setPicking(null)}>Tutup</button></div>
            <Gallery game={s.game} kind={picking.slot === 'characters' ? 'character' : 'battlefield'} selected={board[picking.slot][picking.side]?.id}
              onPick={(card) => { m.act({ type: 'setCard', slot: picking.slot, side: picking.side, card }); setPicking(null); }} />
          </>
        )}
      </dialog>
    </main>
  );
}
