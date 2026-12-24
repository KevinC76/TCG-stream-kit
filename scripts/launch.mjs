/** Dipakai "Mulai (Windows).bat" dan "Mulai (Mac).command": menyiapkan yang belum ada, lalu menjalankan server. */
import { execSync, exec } from 'node:child_process';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname ?? '.', '..');
process.chdir(root);
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 18)) {
  console.error(`Node.js ${process.versions.node} terlalu lama. Pasang versi LTS terbaru dari https://nodejs.org`);
  process.exit(1);
}
const stop = (message) => { console.error(`\n${message}`); process.exit(1); };
const run = (cmd) => execSync(cmd, { stdio: 'inherit' });

// Instal ulang hanya bila daftar dependensi berubah, misalnya setelah mengambil versi baru.
const lock = readFileSync('package-lock.json', 'utf8');
const stamp = join('node_modules', '.tcg-lock');
const old = 'node_modules.lama';
const restoreOld = () => { rmSync('node_modules', { recursive: true, force: true }); renameSync(old, 'node_modules'); };
// Laptop mati di tengah pembaruan: pakai lagi komponen lama yang masih lengkap.
if (existsSync(old) && !existsSync(stamp)) restoreOld();
if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== lock) {
  console.log('Menyiapkan aplikasi, hanya sekali...');
  // npm ci menghapus node_modules lebih dulu, jadi versi lama disimpan sampai yang baru berhasil.
  try {
    rmSync(old, { recursive: true, force: true });
    if (existsSync('node_modules')) renameSync('node_modules', old);
    run('npm ci --omit=dev --no-audit --no-fund');
    writeFileSync(stamp, lock);
    rmSync(old, { recursive: true, force: true });
  } catch {
    if (existsSync(old)) restoreOld();
    else if (!existsSync(stamp)) stop('Aplikasi belum bisa disiapkan. Sambungkan laptop ke internet, lalu buka lagi file ini.');
    console.warn('Pembaruan gagal diunduh. Aplikasi memakai komponen yang sudah ada; coba lagi saat ada internet.');
  }
}
try { run('npm run --silent build -- --logLevel warn'); } catch {
  if (!existsSync(join('dist', 'index.html'))) stop('Tampilan aplikasi gagal disiapkan. Sambungkan laptop ke internet, lalu buka lagi file ini.');
  console.warn('Tampilan terbaru gagal disiapkan. Aplikasi memakai tampilan sebelumnya.');
}
const { IMPORT_VERSION } = await import('../server/cards.ts');
const { readJson } = await import('../server/files.ts');
const versions = readJson(join('data', 'cards', 'versions.json'), {});
const stale = ['riftbound', 'fab', 'duel-masters'].filter((g) => versions[g] !== IMPORT_VERSION);
if (stale.length) {
  console.log(`Mengunduh data kartu ${stale.join(', ')} (bisa beberapa menit)...`);
  try { run(`npm run --silent cards -- --images ${stale.join(' ')}`); } catch { console.warn('Sebagian data kartu gagal diunduh. Skor tetap bisa dipakai; coba lagi nanti dengan: npm run cards -- --images'); }
}
const port = Number(process.env.PORT ?? 3000);
await import('../server/index.ts');
const url = `http://localhost:${port}/control`;
if (!process.env.NO_OPEN) exec(process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`);
