/** Reads lists away from the page, so a large file never freezes the buttons. Only loaded when a list is read. */
import * as decklist from '../../../shared/decklist.ts';
import * as sheet from '../../../shared/sheet.ts';

/** The sheets of one file share one limit. */
const unwrapped = (sheets: sheet.Sheet[]) => { const budget = { cells: sheet.MAX_CELLS }; return sheets.map((s) => ({ ...s, rows: decklist.unwrap(s.rows, budget) })); };
const jobs = {
  file: async (name: string, bytes: Uint8Array) => unwrapped(await sheet.readSheets(name, bytes)),
  pasted: async (text: string) => unwrapped([sheet.readPasted(text)]),
  columns: async (...a: Parameters<typeof decklist.guessColumns>) => decklist.guessColumns(...a),
  decks: async (...a: Parameters<typeof decklist.countDecks>) => decklist.countDecks(...a),
  entrants: async (...a: Parameters<typeof decklist.toEntrants>) => decklist.toEntrants(...a),
};
export type Jobs = typeof jobs;

onmessage = async ({ data: { job, args } }: MessageEvent<{ job: keyof Jobs; args: never[] }>) => {
  try { postMessage({ done: await (jobs[job] as (...a: never[]) => Promise<unknown>)(...args) }); } catch (err) {
    // Only a SheetError is written for the operator.
    postMessage({ error: err instanceof sheet.SheetError ? err.message : '' });
  }
};
