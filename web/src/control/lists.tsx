import { useState } from 'react';
import type { Columns } from '../../../shared/decklist.ts';
import type { GameId } from '../../../shared/game.ts';
import type { Sheet } from '../../../shared/sheet.ts';
import type { Jobs } from './list.worker.ts';

const UNREADABLE = 'The list could not be read. Save it again as .xlsx or .csv, then try once more.';

/** Runs one job in the background. Each has its own worker, so a broken file cannot block the next one. */
export function run<J extends keyof Jobs>(job: J, ...args: Parameters<Jobs[J]>): ReturnType<Jobs[J]> {
  return new Promise((done, fail) => {
    const worker = new Worker(new URL('./list.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { worker.terminate(); if ('done' in data) done(data.done); else fail(new Error(data.error || UNREADABLE)); };
    worker.onerror = () => { worker.terminate(); fail(new Error('The part that reads lists did not load. Check that the Start window is open, then reload this page.')); };
    worker.postMessage({ job, args });
  }) as ReturnType<Jobs[J]>;
}

export interface List { name: string; sheets: Sheet[]; sheet: number; columns: Columns }

/** A list on its way from a file or the clipboard to the page. */
export function useList(game: GameId) {
  const [list, setList] = useState<List | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** Shows what goes wrong instead of throwing. */
  const work = async (f: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await f(); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  const load = async (name: string, sheets: Sheet[], sheet = 0) => {
    if (!sheets[sheet]?.rows.length) throw new Error(`${name} has no rows. Put the list on a sheet of its own, then try again.`);
    setList({ name, sheets, sheet, columns: await run('columns', game, sheets[sheet].rows) });
  };
  return {
    list, busy, error, setError, work,
    file: (f?: File) => f && work(async () => {
      // A file on a phone can be a link to a cloud copy that is not there any more.
      const bytes = await f.arrayBuffer().catch(() => { throw new Error(`${f.name} could not be opened. Choose it again, or save a copy on this device.`); });
      await load(f.name, await run('file', f.name, new Uint8Array(bytes)));
    }),
    paste: (text: string) => work(async () => load('Pasted list', await run('pasted', text))),
    pick: (sheet: number) => list && work(() => load(list.name, list.sheets, sheet)),
    columns: (change: Partial<Columns>) => setList((l) => l && { ...l, columns: { ...l.columns, ...change } }),
    clear: () => { setList(null); setError(''); },
  };
}
export type ListState = ReturnType<typeof useList>;

export function FileButton({ l, primary, children }: { l: ListState; primary?: boolean; children: string }) {
  return <label className={`btn pick ${primary ? 'primary' : ''} ${l.busy ? 'off' : ''}`}>{l.busy ? 'Reading…' : children}<input type="file" disabled={l.busy} accept=".xlsx,.csv,.tsv,.txt" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void l.file(f); }} /></label>;
}

type Key = 'deck' | 'deck2' | 'count' | 'player' | 'place';
const PREVIEW = 5;

/** The guessed columns, which the operator can change, above the first rows. */
export function ColumnCheck({ l, fields }: { l: ListState; fields: { key: Key; label: string; none?: string }[] }) {
  const { sheets, sheet, columns, name } = l.list!;
  const { rows } = sheets[sheet];
  const used = fields.map((f) => columns[f.key]).filter((c) => c !== null);
  const width = Math.max(1, ...rows.slice(0, 50).map((r) => r.length));
  // A title can stand above the table, so the names are in the first row that fills the used columns.
  const top = columns.header ? Math.max(0, rows.findIndex((r) => r.filter(Boolean).length >= Math.min(2, width) && used.every((c) => r[c]))) : -1;
  const body = rows.slice(top + 1).filter((r) => r.some(Boolean));
  const title = (i: number) => rows[top]?.[i]?.trim() || `Column ${i + 1}`;
  return (
    <>
      <h3>{name}, {body.length} {body.length === 1 ? 'row' : 'rows'}</h3>
      {sheets.length > 1 && <label className="field"><span>Sheet</span><select value={sheet} disabled={l.busy} onChange={(e) => void l.pick(Number(e.target.value))}>{sheets.map((x, i) => <option key={i} value={i}>{x.name} ({x.rows.length} rows)</option>)}</select></label>}
      <div className="casters">
        {fields.map(({ key, label, none }) => (
          <label key={key} className="field"><span>{label}</span>
            <select value={columns[key] ?? ''} onChange={(e) => l.columns({ [key]: e.target.value === '' ? null : Number(e.target.value) })}>
              {(none || columns[key] === null) && <option value="" disabled={!none}>{none ?? 'Choose a column'}</option>}
              {Array.from({ length: width }, (_, i) => <option key={i} value={i}>{title(i)}</option>)}
            </select>
          </label>
        ))}
      </div>
      <label className="switch"><input type="checkbox" role="switch" checked={columns.header} onChange={(e) => l.columns({ header: e.target.checked })} />The list has column names above it</label>
      <div className="scroll" tabIndex={0} role="region" aria-label="First rows of the list">
        <table>
          <thead><tr>{Array.from({ length: width }, (_, i) => <th key={i} className={used.includes(i) ? 'use' : ''}>{title(i)}</th>)}</tr></thead>
          <tbody>{body.slice(0, PREVIEW).map((r, y) => <tr key={y}>{Array.from({ length: width }, (_, i) => <td key={i} className={used.includes(i) ? 'use' : ''}>{r[i]}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <p className="lead">The marked columns are used. {body.length > PREVIEW && `First ${PREVIEW} rows.`}</p>
    </>
  );
}

export function Skipped({ rows }: { rows: { line: number; why: string }[] }) {
  if (!rows.length) return null;
  return <details className="note warn"><summary>{rows.length === 1 ? '1 line was skipped' : `${rows.length} lines were skipped`}</summary><ul>{rows.map((r, i) => <li key={i}>Line {r.line}: {r.why}</li>)}</ul></details>;
}
