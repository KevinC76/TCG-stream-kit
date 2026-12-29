import { useState } from 'react';
import { GAMES, type GameId, type MatchState } from '../../../shared/game.ts';
import { DECK_IS_CARD, DECK_WORD, MAX_DECKS, chartRows, share, type DeckRow, type Metagame } from '../../../shared/metagame.ts';
import { SCENES } from '../../../shared/scenes.ts';
import { findDecks } from '../useMatch.ts';
import type { Match } from './fields.tsx';
import { ColumnCheck, FileButton, Skipped, run, useList } from './lists.tsx';
import { SceneButton, isReady, liveScene, putOnStream } from './StreamView.tsx';

const STEPS = ['Choose file', 'Check columns', 'Preview', 'On stream'];

interface Draft {
  decks: DeckRow[];
  skipped: { line: number; why: string }[];
  /** Pairs that may be the same deck. Only the operator decides. */
  alike: [string, string][];
  /** Names without a card, or null when the pictures could not be looked up. */
  unknown: string[] | null;
}

/** What a list of decks is made of, for one or many. */
const wordFor = (game: GameId, n: number) => { const w = DECK_WORD[game]; return w === 'Inks' ? (n === 1 ? 'ink pair' : 'ink pairs') : n === 1 ? w : `${w}${w.endsWith('o') ? 'es' : 's'}`; };
const byCount = (a: DeckRow, b: DeckRow) => b.count - a.count || a.name.localeCompare(b.name);

/** The smaller deck goes into the larger one, also in the other questions. */
function merge(d: Draft, small: DeckRow, large: DeckRow): Draft {
  const into = (name: string) => (name === small.name ? large.name : name);
  const pairs = d.alike.map(([a, b]): [string, string] => [into(a), into(b)]).filter(([a, b]) => a !== b);
  return {
    ...d, unknown: d.unknown && d.unknown.filter((n) => n !== small.name),
    decks: d.decks.filter((r) => r !== small).map((r) => (r === large ? { ...r, count: r.count + small.count, image: r.image ?? small.image } : r)).sort(byCount),
    alike: pairs.filter(([a, b], i) => pairs.findIndex(([x, y]) => (x === a && y === b) || (x === b && y === a)) === i),
  };
}

export function MetagameView({ m, s, open }: { m: Match; s: MatchState; open: boolean }) {
  const { game } = s;
  const word = DECK_WORD[game];
  const l = useList(game);
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [adding, setAdding] = useState(false);
  const shown = s.metagame;
  const step = draft && adding ? 3 : l.list && adding ? 2 : shown && !adding ? 4 : 1;

  const count = () => l.work(async () => {
    const { sheets, sheet, columns } = l.list!;
    const { decks, skipped, alike } = await run('decks', game, sheets[sheet].rows, columns);
    if (!decks.length) throw new Error(`No ${wordFor(game, 2)} found in that column. Choose another column.`);
    const cards = DECK_IS_CARD.includes(game) && decks.length <= MAX_DECKS ? await findDecks(game, decks.map((d) => d.name)).catch(() => null) : {};
    // Two spellings of one card are the same question as two names that look alike.
    const twins = decks.flatMap((a, i) => decks.slice(i + 1).filter((b) => cards?.[a.name] && cards[a.name]!.name === cards[b.name]?.name).map((b): [string, string] => [a.name, b.name]));
    const asked = (a: string, b: string) => alike.some((p) => p.includes(a) && p.includes(b));
    setDraft({
      decks: decks.map((d) => ({ ...d, image: cards?.[d.name]?.image ?? null })).sort(byCount), skipped,
      alike: [...alike, ...twins.filter(([a, b]) => !asked(a, b))],
      unknown: cards && (DECK_IS_CARD.includes(game) ? decks.filter((d) => !cards[d.name]).map((d) => d.name) : []),
    });
  });
  /** An older draft must not come back in place of the new list. */
  const begin = () => { setDraft(null); setAdding(true); };
  const again = () => { l.clear(); setText(''); begin(); };
  const save = () => { m.act({ type: 'metagame', game, rows: draft!.decks }); l.setError(''); setAdding(false); scrollTo(0, 0); };

  return (
    <section className="panel narrow">
      <h2>Metagame</h2>
      <ol className="steps">{STEPS.map((name, i) => <li key={name} className={i + 1 < step ? 'done' : ''} aria-current={i + 1 === step ? 'step' : undefined}><span>{name}</span></li>)}</ol>
      {step === 1 && (
        <>
          <h3>Upload the list of decks</h3>
          <p className="lead">One row per player, or one row per deck with a count. Player names stay on this device.</p>
          <FileButton l={{ ...l, file: (f) => { begin(); return l.file(f); } }} primary>Choose an Excel or CSV file</FileButton>
          {l.error && <p className="note bad" role="alert">{l.error}</p>}
          <label className="field"><span>Or paste from a spreadsheet</span><textarea rows={5} value={text} spellCheck={false} placeholder={`Name\t${word}`} onChange={(e) => setText(e.target.value)} /></label>
          <button className="btn" disabled={!text.trim() || l.busy} onClick={() => { begin(); void l.paste(text); }}>Use the pasted list</button>
          <div className="samples">
            <p className="lead">No list yet? Examples for {GAMES[game].label}:</p>
            <p>One row per player: <a href={`/samples/${game}-players.xlsx`} download>Excel</a> <a href={`/samples/${game}-players.csv`} download>CSV</a></p>
            <p>One row per deck: <a href={`/samples/${game}-decks.xlsx`} download>Excel</a> <a href={`/samples/${game}-decks.csv`} download>CSV</a></p>
          </div>
          {shown && <button className="btn" onClick={() => { l.setError(''); setAdding(false); }}>Keep the current list</button>}
        </>
      )}
      {step === 2 && (
        <>
          <ColumnCheck l={l} fields={[
            { key: 'deck', label: game === 'lorcana' ? 'Column with the inks' : `Column with the ${word}` },
            ...(game === 'lorcana' ? [{ key: 'deck2' as const, label: 'Column with the second ink', none: 'None: both inks in one column' }] : []),
            { key: 'count', label: 'Column with the count', none: 'None: one row per player' },
          ]} />
          {l.error && <p className="note bad" role="alert">{l.error}</p>}
          <div className="row"><button className="btn" onClick={l.clear}>Back</button><button className="btn primary" disabled={l.busy || l.list!.columns.deck === null} onClick={() => void count()}>{l.busy ? 'Counting…' : 'Continue'}</button></div>
        </>
      )}
      {step === 3 && <Preview m={m} s={s} d={draft!} set={setDraft} onBack={() => setDraft(null)} onSave={save} onShow={() => { save(); putOnStream(m, s, 'metagame').catch((err: Error) => l.setError(err.message)); }} />}
      {step === 4 && shown && (
        <>
          <p className="note" role="status"><b>{liveScene(m, s) === 'metagame' ? 'On stream now.' : 'Ready for the stream.'}</b> {GAMES[shown.game].label}, {shown.total} {shown.total === 1 ? 'player' : 'players'}.</p>
          {shown.game !== game && <p className="note warn">The table now plays {GAMES[game].label}. This list is from {GAMES[shown.game].label}.</p>}
          {open && <iframe className="frame" src="/metagame" title="The metagame as viewers see it" tabIndex={-1} />}
          {l.error && <p className="note bad" role="alert">{l.error}</p>}
          {!isReady(m.obs) && <p className="hint">OBS is not connected. Choose the scene <b>{SCENES.metagame.obs}</b> in OBS yourself, or connect it under <b>Stream</b>.</p>}
          <div className="row">
            <SceneButton m={m} s={s} scene="metagame" label="Show on stream" onError={l.setError} />
            {draft && <button className="btn" onClick={() => setAdding(true)}>Edit</button>}
            <button className="btn" onClick={again}>New list</button>
            <button className="btn" onClick={() => { again(); m.act({ type: 'metagameClear' }); }}>Clear</button>
          </div>
        </>
      )}
    </section>
  );
}

function Preview({ m, s, d, set, onBack, onSave, onShow }: { m: Match; s: MatchState; d: Draft; set: (d: Draft) => void; onBack: () => void; onSave: () => void; onShow: () => void }) {
  const { game } = s;
  const all: Metagame = { game, rows: d.decks, total: d.decks.reduce((n, r) => n + r.count, 0) };
  const { rows, other } = chartRows(all);
  const small = other ? d.decks.slice(rows.length) : [];
  const tooMany = d.decks.length > MAX_DECKS;
  const line = (r: DeckRow) => <li key={r.name}><span>{r.name}</span><span>{r.count}</span><b>{share(r.count, all.total)}</b></li>;
  return (
    <>
      {d.alike.length > 0 && <h3>Are these the same deck?</h3>}
      {d.alike.map((pair) => {
        // With equal counts the longer name stays: it is usually the full name of the card.
        const [large, small] = pair.map((name) => d.decks.find((r) => r.name === name)!).sort((a, b) => b.count - a.count || b.name.length - a.name.length);
        return (
          <div key={pair.join('\n')} className="merge"><p>“{small.name}” ({small.count}) and <b>{large.name}</b> ({large.count})</p>
            <button className="btn" aria-label={`Merge ${small.name} into ${large.name}`} onClick={() => set(merge(d, small, large))}>Merge</button>
            <button className="btn" aria-label={`Keep ${small.name} apart from ${large.name}`} onClick={() => set({ ...d, alike: d.alike.filter((p) => p !== pair) })}>Keep apart</button>
          </div>
        );
      })}
      <h3>{all.total} {all.total === 1 ? 'player' : 'players'}, {d.decks.length} {wordFor(game, d.decks.length)}</h3>
      <Skipped rows={d.skipped} />
      {tooMany && <p className="note bad" role="alert">These are {d.decks.length} different names, and the limit is {MAX_DECKS}. Press Back and check that the column with the {DECK_WORD[game]} is right.</p>}
      {d.unknown === null && <p className="note warn">The pictures could not be looked up, so the chart has none. Press Back and Continue to try again.</p>}
      {!!d.unknown?.length && <p className="hint">No picture for: {d.unknown.join(', ')}. Check the spelling, or go on without.</p>}
      <ul className="result">
        {rows.map(line)}
        {other > 0 && <li className="other"><span>Other ({small.length} {small.length === 1 ? 'deck' : 'decks'})</span><span>{other}</span><b>{share(other, all.total)}</b></li>}
      </ul>
      {other > 0 && <details><summary>Show the decks in “Other”</summary><ul className="result">{small.map(line)}</ul></details>}
      <div className="row">
        <button className="btn" onClick={onBack}>Back</button>
        {isReady(m.obs)
          ? <><button className="btn" disabled={tooMany} onClick={onSave}>Save for later</button><button className="btn primary" disabled={tooMany} onClick={onShow}>Show on stream</button></>
          : <button className="btn primary" disabled={tooMany} onClick={onSave}>Save</button>}
      </div>
    </>
  );
}
