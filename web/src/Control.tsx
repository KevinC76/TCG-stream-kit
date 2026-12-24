import { useEffect, useRef, useState, type FormEvent } from 'react';
import { FORMATS } from '../../shared/formats.ts';
import { GAMES, GAME_IDS, MAX_LOGOS, table, type CardRef, type GameId, type MatchState } from '../../shared/game.ts';
import { ColorFilter } from './ColorFilter.tsx';
import { Credit } from './Credit.tsx';
import { fitLogo } from './logo.ts';
import { upload, useMatch } from './useMatch.ts';

type Match = ReturnType<typeof useMatch>;
type Kind = 'character' | 'battlefield' | 'card';
type Slot = 'characters' | 'battlefields';
interface Pick { slot: Slot; seat: number; index: number }
type Found = CardRef & { detail: string };

/** Input teks yang mengirim saat selesai diketik, bukan tiap huruf. */
function Field({ label, value, onSave, number }: { label: string; value: string | number; onSave: (v: string) => void; number?: boolean }) {
  const [draft, setDraft] = useState(String(value));
  const latest = useRef(value);
  latest.current = value;
  const input = useRef<HTMLInputElement>(null);
  const typing = useRef(false);
  // Perubahan dari HP atau laptop lain tidak boleh menimpa isian yang sedang diketik.
  useEffect(() => { if (!typing.current) setDraft(String(value)); }, [value]);
  useEffect(() => { if (number && !typing.current && document.activeElement === input.current) input.current?.select(); }, [draft, number]);
  // Kalau kiriman hilang atau ditolak server, kolom kembali menampilkan nilai yang sebenarnya.
  const check = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(check.current), []);
  const save = () => { typing.current = false; if (draft !== String(value)) { if (number && !/^\d+$/.test(draft)) return setDraft(String(value)); onSave(draft); clearTimeout(check.current); check.current = setTimeout(() => typing.current || setDraft(String(latest.current)), 1500); } };
  return (
    <label className="field"><span>{label}</span>
      <input ref={input} value={draft} inputMode={number ? 'numeric' : undefined} autoComplete="off" spellCheck={false} enterKeyHint="done"
        // Angka dan nama bawaan selalu diganti seluruhnya, jadi tidak perlu dihapus dulu.
        onFocus={(e) => { if (number || /^Pemain \d$/.test(draft)) e.target.select(); }}
        onChange={(e) => { typing.current = true; clearTimeout(check.current); setDraft(e.target.value); }} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
    </label>
  );
}

function Stepper({ label, value, onSet, onAdd }: { label: string; value: number; onSet: (n: number) => void; onAdd: (d: 1 | -1) => void }) {
  return (
    <div className="stepper"><span aria-hidden>{label}</span>
      <button onClick={() => onAdd(-1)} disabled={value <= 0} aria-label={`Kurangi ${label}`}>−</button>
      <Field label={label} number value={value} onSave={(v) => onSet(Number(v))} />
      <button onClick={() => onAdd(1)} aria-label={`Tambah ${label}`}>+</button>
    </div>
  );
}

/** Galeri memakai gambar kecil; gambar penuh hanya diambil untuk stream. */
const thumb = (src: string) => (src.startsWith('/img/card/') ? `${src}?s=1` : src);

function useCards(game: GameId, kind: Kind, query: string, colors: string, version: number) {
  const [result, set] = useState<{ cards: Found[]; error: string; loading: boolean }>({ cards: [], error: '', loading: true });
  useEffect(() => {
    const abort = new AbortController();
    // Hasil lama dibuang supaya operator tidak mengklik kartu yang salah saat pencarian berjalan.
    set({ cards: [], error: '', loading: true });
    const t = setTimeout(() => {
      // Kartu biasa mencari di seluruh katalog; battlefield dan legend ikut bisa di-spotlight.
      const params = new URLSearchParams({ q: query, ...(kind === 'card' ? {} : { kind }), ...(colors && { colors }) });
      fetch(`/api/cards/${game}?${params}`, { signal: abort.signal })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
        .then((cards) => set({ cards, error: '', loading: false }))
        .catch(() => abort.signal.aborted || set({ cards: [], error: game === 'mtg' ? 'Kartu tidak bisa dimuat. Cek internet laptop, lalu ubah pencarian.' : 'Kartu tidak bisa dimuat. Ubah pencarian untuk mencoba lagi.', loading: false }));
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
  // Formulir ada di bawah galeri, jadi bisa di luar layar saat "Ganti gambar" ditekan.
  useEffect(() => { if (replace) form.current?.scrollIntoView({ block: 'center' }); }, [replace]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const f = file.current?.files?.[0];
    if (!f) return setError('Pilih file gambar dulu.');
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
      {replace ? <p>Ganti gambar <b>{replace.name}</b></p> : <input required placeholder="Nama kartu baru…" autoComplete="off" aria-label="Nama kartu baru" value={name} onChange={(e) => setName(e.target.value)} />}
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" aria-label="File gambar" />
      <button className="btn" disabled={busy}>{busy ? 'Mengupload…' : 'Upload gambar'}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

function Gallery({ game, kind, library, onPick, selected }: { game: GameId; kind: Kind; library: number; onPick: (c: Found) => void; selected?: string }) {
  const [query, setQuery] = useState('');
  const [colors, setColors] = useState<string[]>([]);
  // Battlefield dan hero FAB tidak punya warna.
  const colored = kind === 'card' || (kind === 'character' && game !== 'fab');
  const [replace, setReplace] = useState<Found | null>(null);
  const [editing, setEditing] = useState(false);
  const { cards, error, loading } = useCards(game, kind, query, colors.join(','), library);
  const empty = error || (loading ? 'Mencari…' : game === 'mtg' && query.trim().length < 2 && !colors.length ? 'Ketik minimal 2 huruf nama kartu atau pilih warna.' : 'Tidak ada kartu yang cocok.');
  return (
    <div className="gallery">
      <input type="search" placeholder="Cari nama kartu…" autoComplete="off" spellCheck={false} enterKeyHint="search" aria-label="Cari nama kartu" value={query} onChange={(e) => setQuery(e.target.value)} />
      {colored && <ColorFilter game={game} selected={colors} onChange={setColors} />}
      {cards.length === 0 ? <p className="muted" role="status">{empty}</p> : (
        <ul className={`cards ${kind}`}>
          {cards.map((c) => (
            <li key={c.id} className={c.id === selected ? 'selected' : ''}>
              <button onClick={() => onPick(c)} title={c.detail} aria-pressed={c.id === selected}>
                {c.image ? <img loading="lazy" decoding="async" src={thumb(c.image)} alt="" /> : <span className="noimg">Belum ada gambar</span>}
                <span>{c.name}</span>
              </button>
              {editing && game !== 'mtg' && <button className="link" onClick={() => setReplace(c)}>Ganti gambar</button>}
            </li>
          ))}
        </ul>
      )}
      {kind === 'card' && cards.length >= 60 && <p className="hint">Hanya 60 kartu pertama yang tampil. Ketik sebagian nama untuk mempersempit.</p>}
      <details open={editing} onToggle={(e) => { setEditing(e.currentTarget.open); if (!e.currentTarget.open) setReplace(null); }}>
        <summary>Upload gambar sendiri</summary>
        {game !== 'mtg' && !replace && <p className="hint">Isi nama untuk kartu baru, atau tekan "Ganti gambar" di bawah kartu yang sudah ada.</p>}
        <Uploader key={replace?.id ?? 'new'} game={game} kind={kind} replace={replace} onDone={(c) => { if (replace) { setEditing(false); setReplace(null); } else onPick(c); }} />
      </details>
    </div>
  );
}

function PlayerPanel({ m, s, side, pick }: { m: Match; s: MatchState; side: number; pick: (p: Pick) => void }) {
  const g = GAMES[s.game];
  const { board: b, character, seatsOf } = table(s);
  const score = (delta: number) => m.act({ type: 'score', game: s.game, side, delta });
  const steps = g.counter === 'Life' ? [-5, -1, 1, 5] : [-1, 1];
  const slot = (key: Slot, seat: number, label: string, index = 0) => {
    const card = key === 'characters' ? b.characters[seat] : b.battlefields[seat][index];
    return (
      <div className="slot" role="group" aria-label={`${label}, ${s.names[seat] || `Pemain ${seat + 1}`}`} key={`${key}${seat}${index}`}>
        {card?.image ? <img src={thumb(card.image)} alt="" /> : <span className="noimg" />}
        <div><small>{label}</small><b>{card?.name ?? 'Tertutup'}</b></div>
        <span className="slot-act">
          {card && <button className="link" aria-label="Tutup kartu" onClick={() => m.act({ type: 'setCard', slot: key, seat, index, card: null })}>Tutup</button>}
          <button className="btn" onClick={() => pick({ slot: key, seat, index })}>{card ? 'Ganti' : 'Pilih'}</button>
        </span>
      </div>
    );
  };
  return (
    <section className="panel player" id={`p${side + 1}`}>
      {seatsOf(side).map((seat) => <Field key={seat} label={`Nama pemain ${seat + 1}`} value={s.names[seat]} onSave={(name) => m.act({ type: 'setName', seat, name })} />)}
      <div className="big-score">
        <Field label={g.counter} number value={b.scores[side]} onSave={(v) => m.act({ type: 'setScore', game: s.game, side, value: Number(v) })} />
        <div className={steps.length > 2 ? 'four' : ''}>{steps.map((d) => <button key={d} onClick={() => score(d)}>{d > 0 ? `+${d}` : `−${-d}`}</button>)}</div>
      </div>
      <Stepper label="Game wins" value={s.gameWins[side]} onSet={(value) => m.act({ type: 'setWins', field: 'gameWins', side, value })} onAdd={(delta) => m.act({ type: 'addWins', field: 'gameWins', side, delta })} />
      <Stepper label="Round wins" value={s.roundWins[side]} onSet={(value) => m.act({ type: 'setWins', field: 'roundWins', side, value })} onAdd={(delta) => m.act({ type: 'addWins', field: 'roundWins', side, delta })} />
      <div className="row">
        <button className="btn primary" onClick={() => m.act({ type: 'winGame', side })}>Menang game</button>
        <button className="btn" onClick={() => m.act({ type: 'winRound', side })}>Menang ronde</button>
      </div>
      {seatsOf(side).map((seat) => [character && slot('characters', seat, character), g.battlefield && b.battlefields[seat].map((_, n) => slot('battlefields', seat, `Battlefield ${n + 1}`, n))])}
    </section>
  );
}

interface Ask { title: string; text: string; yes: string; run: () => void }

/** Hanya untuk tindakan yang menghapus data pertandingan; sisanya cukup dengan Undo. */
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
            <button className="btn" onClick={onClose}>Batal</button>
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
        <p>PIN tertulis di jendela terminal laptop server.</p>
        <input autoFocus inputMode="numeric" autoComplete="off" aria-label="PIN" value={pin} onChange={(e) => setPin(e.target.value)} />
        <button className="btn primary" disabled={!m.online || !pin}>Masuk</button>
        <p className="error" role="alert">{m.online ? m.message : 'Menyambung ke server…'}</p>
      </form>
    </main>
  );
}

function BackUpload({ game }: { game: GameId }) {
  const [note, setNote] = useState('');
  const send = async (f?: File) => {
    if (!f) return;
    try { await upload({ game, kind: 'back', name: `Belakang kartu ${GAMES[game].label}` }, f); setNote('Tersimpan dan sudah dipakai di overlay.'); } catch (err) { setNote((err as Error).message); }
  };
  return (
    <details>
      <summary>Ganti gambar belakang kartu {GAMES[game].label}</summary>
      <input type="file" aria-label="Gambar belakang kartu" accept="image/png,image/jpeg,image/webp" onChange={(e) => send(e.target.files?.[0])} />
      <p role="status">{note}</p>
    </details>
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
  const [picking, setPicking] = useState<Pick | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [logoError, setLogoError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (picking) { dialog.current?.showModal(); if (matchMedia('(pointer: fine)').matches) dialog.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus(); } else dialog.current?.close(); }, [picking]);
  // Laptop lain mengganti permainan: pilihan yang masih terbuka sudah tidak berlaku.
  useEffect(() => { setPicking(null); setAsk(null); }, [s?.game, s && s.boards[s.game].format]);
  // Tetap tampilkan panel saat koneksi terputus sebentar; layar PIN hanya untuk yang belum pernah masuk.
  const [entered, setEntered] = useState(false);
  useEffect(() => { if (m.operator) setEntered(true); else if (m.online && m.message) setEntered(false); }, [m.operator, m.online, m.message]);
  if (!s || !entered) return <Login m={m} />;

  const g = GAMES[s.game];
  const { board, format, sides, character } = table(s);
  const { spotlight } = s;
  const spotText = { show: 'terbuka di stream', back: 'tertutup', off: 'tidak ada di overlay' }[spotlight.mode];
  // Di laptop langsung bisa mengetik; di HP keyboard akan menutupi tombol kartu.
  const focusSearch = () => { if (matchMedia('(pointer: fine)').matches) setTimeout(() => document.querySelector<HTMLInputElement>('#kartu input[type=search]')?.focus({ preventScroll: true })); };
  const played = s.gameWins.some((n) => n > 0);
  const changeGame = (id: GameId) => {
    const run = () => m.act({ type: 'setGame', game: id });
    if (id === s.game || !played) return run();
    setAsk({ title: `Ganti ke ${GAMES[id].label}?`, text: 'Game wins kembali ke 0 dan HP pemain pindah ke permainan ini.', yes: 'Ganti permainan', run });
  };
  const changeFormat = (id: string) => {
    const run = () => m.act({ type: 'setFormat', format: id });
    if (!played && board.scores.slice(0, sides).every((n) => n === board.start)) return run();
    setAsk({ title: 'Ganti format?', text: `${g.counter} kembali ke awal dan game wins kembali ke 0.`, yes: 'Ganti format', run });
  };
  const newMatch = () => setAsk({
    title: 'Mulai pertandingan baru?', text: `Nama pemain, ${g.counter.toLowerCase()}, kartu, game wins, dan round wins dikosongkan. Format, event, dan logo tetap.`,
    yes: 'Mulai baru', run: () => m.act({ type: 'newMatch' }),
  });
  const sendLogos = async (files: File[]) => {
    setLogoError('');
    try { for (const f of files) await upload({ kind: 'logo' }, await fitLogo(f)); } catch (err) { setLogoError((err as Error).message); }
  };
  return (
    <main className="control" data-game={s.game}>
      <header>
        <div className="tabs" role="group" aria-label="Permainan">
          {GAME_IDS.map((id) => <button key={id} aria-pressed={id === s.game} onClick={() => changeGame(id)}>{GAMES[id].label}</button>)}
        </div>
        <div className="bar">
          <nav aria-label="Lompat ke bagian">
            {Array.from({ length: sides }, (_, side) => <a key={side} href={`#p${side + 1}`} aria-label={`P${side + 1}, ${format.team ? 'tim' : 'pemain'} ${side + 1}`}>P{side + 1}</a>)}
            <a href="#atur" aria-label="Atur pertandingan">Atur</a>
            <a href="#kartu" onClick={focusSearch} aria-label="Kartu spotlight">Kartu</a>
          </nav>
          <button className="btn" onClick={m.undo} disabled={!m.canUndo || !m.operator}>Undo</button>
          <span className={`conn ${m.online ? '' : 'off'}`} role="status">{m.online ? 'Tersambung' : 'Terputus, menyambung lagi…'}</span>
        </div>
      </header>
      <fieldset disabled={!m.operator}>
        <div className={`grid n${sides}`}>
          {Array.from({ length: sides }, (_, side) => <PlayerPanel key={`${s.game}-${side}`} m={m} s={s} side={side} pick={setPicking} />)}
          <section className="panel match" id="atur">
            <h2>Pertandingan</h2>
            <label className="field"><span>Format</span>
              <select value={format.id} onChange={(e) => changeFormat(e.target.value)}>
                {FORMATS[s.game].map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
              </select>
            </label>
            {!format.team && (
              <label className="field"><span>Jumlah pemain</span>
                <select value={board.players} onChange={(e) => m.act({ type: 'setNumber', field: 'players', value: Number(e.target.value) })}>{[2, 3, 4].map((n) => <option key={n}>{n}</option>)}</select>
              </label>
            )}
            <Field label="Nama event" value={s.eventName} onSave={(value) => m.act({ type: 'setText', field: 'eventName', value })} />
            <Field label="Label ronde" value={s.roundLabel} onSave={(value) => m.act({ type: 'setText', field: 'roundLabel', value })} />
            <Field label="Game untuk menang (Bo3 = 2)" number value={board.winsNeeded} onSave={(v) => m.act({ type: 'setNumber', field: 'winsNeeded', value: Number(v) })} />
            {s.game === 'riftbound'
              ? <Field label="Target poin" number value={board.target} onSave={(v) => m.act({ type: 'setNumber', field: 'target', value: Number(v) })} />
              : <Field label={`${g.counter} awal (berlaku saat reset)`} number value={board.start} onSave={(v) => m.act({ type: 'setNumber', field: 'start', value: Number(v) })} />}
            <div className="row">
              <button className="btn" onClick={() => m.act({ type: 'resetScores' })}>Reset {g.counter.toLowerCase()}</button>
              {sides === 2 && <button className="btn" onClick={() => m.act({ type: 'swapSides' })}>Tukar sisi</button>}
              <button className="btn" onClick={newMatch}>Pertandingan baru</button>
            </div>
            <div className="logos">
              <label className="field"><span>Logo toko dan sponsor ({s.logos.length}/{MAX_LOGOS})</span>
                <input type="file" multiple disabled={s.logos.length >= MAX_LOGOS} accept="image/png,image/jpeg,image/webp" onChange={(e) => { const input = e.target; void sendLogos([...(input.files ?? [])]).then(() => { input.value = ''; }); }} />
              </label>
              {s.logos.length > 0 && (
                <ul>{s.logos.map((url, i) => <li key={url}><img src={url} alt={`Logo ${i + 1}`} /><button className="link" aria-label={`Hapus logo ${i + 1}`} onClick={() => m.act({ type: 'removeLogo', url })}>Hapus</button></li>)}</ul>
              )}
            </div>
            <BackUpload key={s.game} game={s.game} />
            {logoError && <p className="error" role="alert">{logoError}</p>}
          </section>
        </div>
        <p className="hint">Menang game: +1 game win, skor kembali ke awal. Menang ronde: +1 round win, game wins kembali ke 0. Semua angka bisa diketik langsung.</p>
        <section className="panel" id="kartu">
          <div className="spot-head">
            <h2>Spotlight kartu</h2>
            <span>{spotlight.card ? `${spotlight.card.name}: ${spotText}` : `Kartu ${spotText}. Klik kartu untuk membukanya di stream.`}</span>
            {spotlight.card && spotlight.mode !== 'show' && <button className="btn primary" onClick={() => m.act({ type: 'spotlightMode', mode: 'show' })}>Buka kartu</button>}
            {spotlight.mode !== 'back' && <button className={`btn ${spotlight.mode === 'show' ? 'primary' : ''}`} onClick={() => m.act({ type: 'spotlightMode', mode: 'back' })}>Tutup kartu</button>}
            {spotlight.mode !== 'off' && <button className="btn" onClick={() => m.act({ type: 'spotlightMode', mode: 'off' })}>Hilangkan dari overlay</button>}
          </div>
          <Gallery key={s.game} game={s.game} kind="card" library={m.library} selected={spotlight.mode === 'show' ? spotlight.card?.id : undefined} onPick={(card) => m.act({ type: 'spotlight', card })} />
        </section>
      </fieldset>
      <Addresses game={s.game} />
      <footer>
        <Credit />
        <p>TCG Stream Kit was created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games. Riot Games does not endorse or sponsor this project.</p>
        <p>Proyek penggemar tidak resmi. Kartu dan artwork adalah milik Riot Games, Legend Story Studios, Wizards of the Coast, dan Takara Tomy.</p>
      </footer>
      <Confirm ask={ask} enabled={m.operator} onClose={() => setAsk(null)} />
      <dialog ref={dialog} onClose={() => setPicking(null)} aria-label="Pilih kartu">
        {picking && (
          <>
            <div className="spot-head"><h2>{picking.slot === 'characters' ? character : `Battlefield ${picking.index + 1}`} untuk {s.names[picking.seat]}</h2><button className="btn" onClick={() => setPicking(null)}>Tutup</button></div>
            {!m.operator && <p className="error" role="alert">Terputus, menyambung lagi…</p>}
            <fieldset disabled={!m.operator}>
            <Gallery game={s.game} kind={picking.slot === 'characters' ? 'character' : 'battlefield'} library={m.library} selected={(picking.slot === 'characters' ? board.characters[picking.seat] : board.battlefields[picking.seat][picking.index])?.id}
              onPick={(card) => { m.act({ type: 'setCard', ...picking, card }); setPicking(null); }} />
            </fieldset>
          </>
        )}
      </dialog>
    </main>
  );
}
