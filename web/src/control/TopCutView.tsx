import { useEffect, useRef, useState } from 'react';
import { MAX_CUT, MIN_CUT, bracketAffected, bracketRounds, bracketSize, roundName, type Bracket, type BracketMatch, type Entrant } from '../../../shared/bracket.ts';
import { starts, table, type MatchState } from '../../../shared/game.ts';
import { DECK_WORD } from '../../../shared/metagame.ts';
import { SCENES } from '../../../shared/scenes.ts';
import type { Ask } from './dialogs.tsx';
import { Field, type Match } from './fields.tsx';
import { ColumnCheck, FileButton, Skipped, run, useList } from './lists.tsx';
import { SceneButton, isReady } from './StreamView.tsx';

/** One player per line: "name, deck", or a tab or semicolon between them when the name has a comma. A number in front, as in "1. Name", is left out. */
const toEntrant = (line: string): Entrant => {
  const at = line.indexOf(['\t', ';'].find((c) => line.includes(c)) ?? ',');
  const [name, deck] = at < 0 ? [line, ''] : [line.slice(0, at), line.slice(at + 1)];
  return { name: name.trim().replace(/^\d+[.)]\s+/, ''), deck: deck.trim() };
};
const toLine = ({ name, deck }: Entrant) => (/[,;]/.test(name + deck) ? `${name}\t${deck}` : deck ? `${name}, ${deck}` : name);
/** The heading of a pasted column is not a player. */
const isHeading = (e: Entrant, i: number) => i === 0 && /^(player|name|nama|pemain|peserta)( name| pemain| peserta)?s?$/i.test(e.name);
const toText = (list: Entrant[]) => list.map(toLine).join('\n');
const inCut = (n: number) => Number.isInteger(n) && n >= MIN_CUT && n <= MAX_CUT;

function Setup({ m, s, ask, onDone }: { m: Match; s: MatchState; ask: (a: Ask) => void; onDone: () => void }) {
  const b = s.bracket;
  const l = useList(s.game);
  const [text, setText] = useState(() => (b ? toText(b.entrants) : ''));
  /** Empty = as many as there are names. */
  const [size, setSize] = useState('');
  const [skipped, setSkipped] = useState<{ line: number; why: string }[]>([]);
  const list = text.split('\n').map(toEntrant).filter((e, i) => e.name && !isHeading(e, i));
  const n = size === '' ? list.length : Number(size);
  const cut = list.slice(0, inCut(n) ? n : MAX_CUT);
  const byes = inCut(n) ? bracketSize(n) - n : 0;
  const ready = inCut(n) && cut.length === n;
  const seeds = useRef<HTMLOListElement>(null);
  const [moved, setMoved] = useState<{ to: number; by: 1 | -1 } | null>(null);
  // The focus follows the player, so the same button can be pressed again.
  useEffect(() => { if (moved) { const li = seeds.current?.children[moved.to]; (li?.querySelector<HTMLElement>(`button[data-by="${moved.by}"]:enabled`) ?? li?.querySelector<HTMLElement>('button:enabled'))?.focus({ preventScroll: true }); } }, [moved]);
  const move = (from: number, by: 1 | -1) => {
    const next = [...list];
    [next[from], next[from + by]] = [next[from + by], next[from]];
    setText(toText(next));
    setMoved({ to: from + by, by });
  };
  const useColumns = () => l.work(async () => {
    const { sheets, sheet, columns } = l.list!;
    const r = await run('entrants', sheets[sheet].rows, columns);
    if (!r.entrants.length) throw new Error('No players found in that column. Choose another column.');
    setText(toText(r.entrants)); setSkipped(r.skipped); l.clear();
    // A whole tournament was loaded, so the usual top cut is the first guess.
    if (r.entrants.length > MAX_CUT && size === '') setSize('8');
  });
  const start = () => {
    const go = () => { m.act({ type: 'bracketStart', entrants: cut }); onDone(); };
    if (!b?.winners.some((round) => round.some((w) => w !== null))) return go();
    ask({ title: 'Make a new bracket?', text: `The results of the current top ${b.entrants.length} are cleared.`, yes: 'Make bracket', run: go });
  };
  return (
    <div className="cols">
      <section className="panel">
        <h2>Players</h2>
        {l.list ? (
          <>
            <ColumnCheck l={l} fields={[
              { key: 'player', label: 'Column with the player' },
              { key: 'deck', label: `Column with the ${DECK_WORD[s.game]}`, none: 'None' },
              { key: 'place', label: 'Column with the place or seed', none: 'None: best player first' },
            ]} />
            {l.error && <p className="note bad" role="alert">{l.error}</p>}
            <div className="row"><button className="btn" onClick={l.clear}>Back</button><button className="btn primary" disabled={l.busy || l.list.columns.player === null} onClick={() => void useColumns()}>{l.busy ? 'Reading…' : 'Use these players'}</button></div>
          </>
        ) : (
          <>
            <div className="field"><span>Size of the top cut</span><div className="row" role="group" aria-label="Quick sizes">{[4, 8, 16].map((q) => <button key={q} className="btn" aria-pressed={n === q} onClick={() => setSize(String(q))}>{q}</button>)}</div></div>
            <label className="field"><span>Or any number from {MIN_CUT} to {MAX_CUT}</span><input type="number" inputMode="numeric" min={MIN_CUT} max={MAX_CUT} value={size} placeholder={list.length ? String(list.length) : ''} onChange={(e) => setSize(e.target.value)} /></label>
            <label className="field"><span>One player per line, best seed first: name, deck</span>
              <textarea rows={9} value={text} spellCheck={false} autoComplete="off" onChange={(e) => { setText(e.target.value); setSkipped([]); }}
                // Cells from a spreadsheet can have a heading and other columns, so they get the same check as a file.
                onPaste={(e) => { const cells = e.clipboardData.getData('text/plain'); if (cells.includes('\t')) { e.preventDefault(); void l.paste(cells); } }} />
            </label>
            <FileButton l={l}>Load from a file</FileButton>
            {l.error && <p className="note bad" role="alert">{l.error}</p>}
            <Skipped rows={skipped} />
          </>
        )}
      </section>
      <section className="panel">
        <h2>Check the seeds</h2>
        <p className="lead" role="status">
          {!list.length ? 'Type or load the players first.'
            : !inCut(n) ? `A top cut has ${MIN_CUT} to ${MAX_CUT} players. ${size === '' ? `There ${list.length === 1 ? 'is 1 name' : `are ${list.length} names`}, so choose a size.` : ''}`
            : cut.length < n ? `${cut.length} of ${n} players. Add ${n - cut.length} more, or change the size.`
            : `${n} of ${n} players. ${byes ? byes === 1 ? 'The top seed gets a bye.' : `The top ${byes} seeds get a bye.` : 'Nobody gets a bye.'}${list.length > n ? ` ${list.length - n} more ${list.length - n === 1 ? 'name is' : 'names are'} left out.` : ''}`}
        </p>
        {cut.length > 0 && (
          <ol className="seeds" ref={seeds}>
            {cut.map((e, i) => (
              <li key={i}><i>{i + 1}</i><span>{e.name}{e.deck && <small>{e.deck}</small>}</span>{i < byes && <em>Bye</em>}
                <button className="btn" data-by={-1} aria-label={`Move ${e.name} up, now seed ${i + 1}`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                <button className="btn" data-by={1} aria-label={`Move ${e.name} down, now seed ${i + 1}`} disabled={i === cut.length - 1} onClick={() => move(i, 1)}>↓</button>
              </li>
            ))}
          </ol>
        )}
        <div className="row">{b && <button className="btn" onClick={onDone}>Keep the current bracket</button>}<button className="btn primary" disabled={!ready} onClick={start}>Make bracket</button></div>
      </section>
    </div>
  );
}

function EditPlayers({ m, b, word, onDone, onNew }: { m: Match; b: Bracket; word: string; onDone: () => void; onNew: () => void }) {
  return (
    <>
      <h3>Correct a name</h3>
      <p className="lead">The results stay. A name that is on the scoreboard now changes there after <b>Put on the table again</b>.</p>
      <ol className="edits">
        {b.entrants.map((e, i) => (
          <li key={i}>
            {(['name', 'deck'] as const).map((field) => <Field key={field} label={`${field === 'name' ? 'Player' : word} ${i + 1}`} value={e[field]} onSave={(value) => m.act({ type: 'bracketEntrant', seed: i + 1, field, value })} />)}
          </li>
        ))}
      </ol>
      <div className="row"><button className="btn" onClick={onNew}>New bracket</button><button className="btn" onClick={() => { onDone(); m.act({ type: 'bracketClear' }); }}>Clear bracket</button><button className="btn primary" onClick={onDone}>Done</button></div>
    </>
  );
}

const HALVES = { auto: 'Take turns', top: 'Top half', bottom: 'Bottom half' } as const;

function Results({ m, s, b, ask, onNew }: { m: Match; s: MatchState; b: Bracket; ask: (a: Ask) => void; onNew: () => void }) {
  const rounds = bracketRounds(b);
  const size = 2 ** rounds.length;
  const name = (seed: number) => b.entrants[seed - 1].name;
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  // Phones start at the first round that is not finished.
  const [open, setOpen] = useState(() => { const r = rounds.findIndex((list) => list.some((x) => !x.winner)); return r < 0 ? rounds.length - 1 : r; });
  // A new bracket of the same size starts at the first round again.
  const fresh = b.winners.every((round) => round.every((w) => w === null));
  useEffect(() => { if (fresh) setOpen(0); }, [fresh]);
  const at = Math.min(open, rounds.length - 1);
  const { board, sides } = table(s);
  const duel = board.players === 2;
  const champion = rounds.at(-1)![0].winner;
  const isNow = (r: number, i: number) => b.onTable?.round === r && b.onTable.match === i;

  const win = (round: number, match: number, x: BracketMatch, side: 0 | 1) => {
    const now = b.winners[round][match];
    const next = now === side ? null : side;
    const go = () => m.act({ type: 'bracketWin', round, match, side: next });
    if (now === null) return go();
    const lost = bracketAffected(b, round, match);
    const onTable = !!b.onTable && b.onTable.round > round && match >> (b.onTable.round - round) === b.onTable.match;
    if (!lost && !onTable) return go();
    ask({
      title: next === null ? 'Clear this result?' : `Change the winner to ${name(x.seeds[side]!)}?`,
      text: [`${name(x.winner!)} already moved on.`, lost ? `${lost === 1 ? 'One later result is' : `${lost} later results are`} cleared.` : '', onTable ? 'The scoreboard keeps the old names until you put the match on the table again.' : ''].filter(Boolean).join(' '),
      yes: next === null ? 'Clear result' : 'Change winner', run: go,
    });
  };
  const play = (round: number, match: number, x: BracketMatch) => {
    const go = () => m.act({ type: 'bracketTable', round, match });
    const cards = [...board.characters, ...board.battlefields.flat(), s.spotlight.card];
    const idle = [...s.gameWins, ...s.roundWins].every((n) => n === 0) && !cards.some(Boolean) && board.scores.slice(0, sides).every((n, i) => n === starts(s.game, board)[i]);
    if (idle) return go();
    ask({ title: 'Replace the match on the table?', text: `${s.names[0]} and ${s.names[1]} are on the scoreboard. The names become ${x.seeds.map((seed) => name(seed!)).join(' and ')}, and score, cards, game wins and round wins start again.`, yes: 'Play on the table', run: go });
  };
  const side = (x: BracketMatch, r: number, i: number, k: 0 | 1) => {
    const seed = x.seeds[k];
    if (seed === null) return <div key={k} className="pickw"><i /><span>{x.bye ? 'Bye' : 'To be decided'}</span></div>;
    const won = x.winner === seed;
    // A bye or an unknown opponent leaves nothing to decide.
    const fixed = x.bye || x.seeds.includes(null);
    return <button key={k} className={`pickw ${x.winner && !won ? 'lost' : ''}`} aria-pressed={won} disabled={fixed} onClick={() => win(r, i, x, k)}><i>{seed}</i><span>{name(seed)}</span></button>;
  };
  return (
    <section className="panel">
      <div className="spot-head">
        <h2>Top {b.entrants.length}</h2>
        {!editing && <button className="btn" onClick={() => setEditing(true)}>Edit players</button>}
        <SceneButton m={m} s={s} scene="bracket" label="Show bracket on stream" onError={setError} />
      </div>
      {error && <p className="note bad" role="alert">{error}</p>}
      {!isReady(m.obs) && <p className="hint">OBS is not connected. Choose the scene <b>{SCENES.bracket.obs}</b> in OBS yourself, or connect it under <b>Stream</b>.</p>}
      {editing ? <EditPlayers m={m} b={b} word={DECK_WORD[s.game]} onDone={() => setEditing(false)} onNew={onNew} /> : (
        <>
          {champion
            ? <p className="note" role="status"><b>{name(champion)} won the top cut.</b> The winner is on the bracket scene.</p>
            : <p className="lead">Press the winner of each match, or press it again to clear the result. {duel ? <><b>Play on the table</b> fills in the names and the round on the scoreboard.</> : 'To put a match on the scoreboard, choose a format for two players first.'}</p>}
          {size > 16 && (
            <div className="field"><span>Half of the bracket on stream</span>
              <div className="row" role="group" aria-label="Half of the bracket on stream">{(Object.keys(HALVES) as Bracket['half'][]).map((h) => <button key={h} className="btn" aria-pressed={b.half === h} onClick={() => m.act({ type: 'bracketHalf', half: h })}>{HALVES[h]}</button>)}</div>
            </div>
          )}
          <div className="round-tabs" role="group" aria-label="Round">{rounds.map((_, r) => <button key={r} aria-pressed={r === at} onClick={() => setOpen(r)}>{roundName(size / 2 ** r)}</button>)}</div>
          <div className="rounds">
            {rounds.map((list, r) => (
              <section key={r} className={r === at ? 'open' : ''} aria-label={roundName(size / 2 ** r)}>
                <h3>{roundName(size / 2 ** r)}</h3>
                {list.map((x, i) => {
                  const now = isNow(r, i) && !x.winner;
                  return (
                    <div key={i} className={`bm ${now ? 'now' : ''}`}>
                      {now && <p>{x.seeds.every((seed, k) => name(seed!) === s.names[k]) ? 'On the table' : 'On the table, with other names'}</p>}
                      {([0, 1] as const).map((k) => side(x, r, i, k))}
                      {duel && !x.winner && !x.seeds.includes(null) && <button className="link" onClick={() => play(r, i, x)}>{now ? 'Put on the table again' : 'Play on the table'}</button>}
                    </div>
                  );
                })}
              </section>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

export function TopCutView({ m, s, ask }: { m: Match; s: MatchState; ask: (a: Ask) => void }) {
  const [setup, setSetup] = useState(false);
  const b = s.bracket;
  if (b && !setup) return <Results key={b.entrants.length} m={m} s={s} b={b} ask={ask} onNew={() => setSetup(true)} />;
  return <Setup m={m} s={s} ask={ask} onDone={() => setSetup(false)} />;
}
