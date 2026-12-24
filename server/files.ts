import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { rename } from 'node:fs/promises';

/** Laptop bisa mati mendadak saat menulis, jadi file ditulis lengkap dulu baru dipindahkan. */
export function writeAtomic(file: string, data: unknown) {
  writeFileSync(`${file}.tmp`, JSON.stringify(data));
  renameSync(`${file}.tmp`, file);
}

/** File yang rusak disisihkan supaya server tetap bisa menyala. */
export function readJson<T>(file: string, fallback: T): T {
  if (!existsSync(file)) return fallback;
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (data === null || Array.isArray(data) !== Array.isArray(fallback)) throw new Error('isi tidak sesuai');
    return data as T;
  } catch (err) {
    console.warn(`${file} tidak terbaca dan disisihkan:`, (err as Error).message);
    try { renameSync(file, `${file}.rusak-${Date.now()}`); } catch { /* tetap jalan dengan data kosong */ }
    return fallback;
  }
}

/** Di Windows, antivirus bisa mengunci file baru sesaat sehingga rename gagal. */
export async function moveFile(from: string, to: string) {
  for (let attempt = 1; ; attempt++) {
    try { return await rename(from, to); } catch (err) {
      if (attempt === 6) throw err;
      await new Promise((r) => setTimeout(r, 50 * attempt));
    }
  }
}
