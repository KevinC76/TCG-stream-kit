import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { rename } from 'node:fs/promises';

/** The laptop can lose power while writing, so files are written in full first, then moved into place. */
export function writeAtomic(file: string, data: unknown) {
  writeFileSync(`${file}.tmp`, JSON.stringify(data));
  renameSync(`${file}.tmp`, file);
}

/** Damaged files are set aside so the server can still start. */
export function readJson<T>(file: string, fallback: T, setAside = true): T {
  if (!existsSync(file)) return fallback;
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (data === null || Array.isArray(data) !== Array.isArray(fallback)) throw new Error('unexpected content');
    return data as T;
  } catch (err) {
    if (!setAside) return fallback; // another program's file
    console.warn(`${file} could not be read and was set aside:`, (err as Error).message);
    try { renameSync(file, `${file}.corrupt-${Date.now()}`); } catch { /* carry on with empty data */ }
    return fallback;
  }
}

/** On Windows, antivirus can briefly lock a new file and make the rename fail. */
export async function moveFile(from: string, to: string) {
  for (let attempt = 1; ; attempt++) {
    try { return await rename(from, to); } catch (err) {
      if (attempt === 6) throw err;
      await new Promise((r) => setTimeout(r, 50 * attempt));
    }
  }
}
