/** Reads lists away from the page, so a large file never freezes the buttons. Only loaded when a list is read. */
import * as decklist from '../../../shared/decklist.ts';
import * as sheet from '../../../shared/sheet.ts';

const unwrapped = (s: sheet.Sheet): sheet.Sheet => ({ ...s, rows: decklist.unwrap(s.rows) });
const jobs = {
  file: async (name: string, bytes: Uint8Array) => (await sheet.readSheets(name, bytes)).map(unwrapped),
  pasted: async (text: string) => [unwrapped(sheet.readPasted(text))],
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
