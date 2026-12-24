/** Dipakai "Mulai (Windows).bat" dan "Mulai (Mac).command": menyiapkan yang belum ada, lalu menjalankan server. */
import { execSync, exec } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname ?? '.', '..');
process.chdir(root);
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 18)) {
  console.error(`Node.js ${process.versions.node} terlalu lama. Pasang versi LTS terbaru dari https://nodejs.org`);
  process.exit(1);
}
const run = (cmd) => execSync(cmd, { stdio: 'inherit' });

// Instal ulang hanya bila daftar dependensi berubah, misalnya setelah mengambil versi baru.
const lock = readFileSync('package-lock.json', 'utf8');
const stamp = join('node_modules', '.tcg-lock');
if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== lock) {
  console.log('Menyiapkan aplikasi, hanya sekali...');
  run('npm ci --omit=dev --no-audit --no-fund');
  writeFileSync(stamp, lock);
}
run('npm run --silent build -- --logLevel warn');
const { IMPORT_VERSION } = await import('../server/cards.ts');
const versionFile = join('data', 'cards', 'version');
if (!existsSync(versionFile) || readFileSync(versionFile, 'utf8') !== IMPORT_VERSION) {
  console.log('Mengunduh data kartu, hanya sekali (beberapa menit)...');
  try { run('npm run --silent cards -- --images'); } catch { console.warn('Sebagian data kartu gagal diunduh. Skor tetap bisa dipakai; coba lagi nanti dengan: npm run cards -- --images'); }
}
const port = Number(process.env.PORT ?? 3000);
await import('../server/index.ts');
const url = `http://localhost:${port}/control`;
if (!process.env.NO_OPEN) exec(process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`);
