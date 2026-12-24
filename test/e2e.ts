/** Uji browser: operator, dua HP, dan overlay. Butuh Google Chrome.
 * Memakai kartu contoh; `E2E_REAL=1` memakai data kartu asli di folder data. */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright';

const root = join(import.meta.dirname, '..');
const shots = process.env.SHOTS ?? join(tmpdir(), 'overlay-shots');
mkdirSync(shots, { recursive: true });
const data = mkdtempSync(join(tmpdir(), 'overlay-e2e-'));
if (process.env.E2E_REAL) for (const d of ['cards', 'cache', 'legends', 'icons', 'backs']) symlinkSync(join(root, 'data', d), join(data, d), 'junction');
else {
  const fixtures = {
    riftbound: { character: ['Miss Fortune - Bounty Hunter', 'Nasus - Curator of the Sands'], battlefield: ['Altar of Blood', "Aspirant's Climb"], card: ['Abandon', 'Bewitching Spirit'] },
    fab: { character: ['Bravo', 'Arakni'] },
    mtg: { card: ['Sol Ring'] },
  };
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  mkdirSync(join(data, 'uploads'));
  writeFileSync(join(data, 'uploads', 'kartu.png'), png);
  const uploads = Object.entries(fixtures).flatMap(([game, kinds]) => Object.entries(kinds).flatMap(([kind, names]) =>
    names.map((name) => ({ id: `upload-${name.toLowerCase().replace(/[^a-z]+/g, '-')}`, game, kind, name, file: 'kartu.png', version: 1 }))));
  writeFileSync(join(data, 'uploads', 'index.json'), JSON.stringify(uploads));
}
const port = process.env.E2E_PORT ?? '3199';
const base = `http://localhost:${port}`;

let server!: ChildProcess;
async function boot() {
  server = spawn('node', ['server/index.ts'], { cwd: root, env: { ...process.env, PORT: port, OVERLAY_DATA: data, OVERLAY_PIN: '424242' }, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 50; i++) { try { await fetch(`${base}/api/info`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server tidak hidup');
}
const step = (s: string) => console.log('ok ', s);

await boot();
const browser = await chromium.launch({ channel: 'chrome' });
const errors: string[] = [];
const open = async (path: string, width: number, height: number, touch = false): Promise<Page> => {
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(`${path}: ${e.message}`));
  await p.goto(base + path);
  return p;
};
const ovScore = (side: number, n: number) => overlay.locator(`.side-${side} .ov-score span`, { hasText: new RegExp(`^${n}$`) }).waitFor();
const shotOverlay = async (name: string) => {
  await overlay.waitForTimeout(700);
  await overlay.evaluate(() => { document.documentElement.style.background = '#7d8a72'; });
  await overlay.screenshot({ path: join(shots, name) });
  await overlay.evaluate(() => { document.documentElement.style.background = ''; });
};
let overlay: Page;
try {
  let phoneA: Page, phoneB: Page, op: Page;
  [overlay, phoneA, phoneB, op] = await Promise.all([open('/overlay', 1920, 1080), open('/score/riftbound', 390, 844, true), open('/score/riftbound', 844, 390, true), open('/control', 1280, 900)]);
  assert.equal(await overlay.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgba(0, 0, 0, 0)');
  step('overlay transparan');

  await op.getByLabel('PIN').fill('424242');
  await op.getByRole('button', { name: 'Masuk' }).click();
  const panel = (i: number) => op.locator('.player').nth(i);
  const name = async (i: number, v: string) => { const f = panel(i).getByLabel(`Nama pemain ${i + 1}`); await f.fill(v); await f.press('Enter'); };
  await name(0, 'Budi');
  await name(1, 'Maximilian Hartanto Wijaya');
  await op.getByLabel('Nama event').fill('Friday Night Riftbound');
  await op.getByLabel('Nama event').press('Enter');
  const pick = async (i: number, slot: number, q: string) => {
    await panel(i).locator('.slot').nth(slot).getByRole('button', { name: /^(Pilih|Ganti)$/ }).click();
    const d = op.getByRole('dialog');
    await d.getByRole('searchbox').fill(q);
    await d.locator('.cards li').filter({ hasText: new RegExp(q, 'i') }).first().locator('button').first().click();
    await d.waitFor({ state: 'hidden' });
  };
  await pick(0, 0, 'Bounty Hunter');
  await pick(1, 0, 'Curator');
  await pick(0, 1, 'Altar');
  await pick(1, 1, 'Aspirant');
  await phoneA.getByRole('button', { name: 'Tambah 1, Budi' }).tap();
  await phoneA.getByRole('button', { name: 'Tambah 1, Budi' }).tap();
  await phoneB.getByRole('button', { name: /Tambah 1, Maximilian/ }).tap();
  await Promise.all([ovScore(0, 2), ovScore(1, 1)]);
  step('dua HP mengubah overlay');

  const rounds = panel(1).getByLabel('Round wins', { exact: true });
  await rounds.fill('3');
  await rounds.press('Enter');
  await overlay.locator('.ov-rounds b', { hasText: '3' }).waitFor();
  step('round wins diatur manual');

  await op.locator('.panel > .gallery').getByRole('searchbox').fill('Bewitching');
  // Klik pertama yang mungkin harus sudah berupa hasil pencarian baru, bukan hasil lama.
  await op.locator('.panel > .gallery .cards li button').first().click();
  await overlay.locator('.ov-spot.in img').waitFor();
  await op.getByText(/(Bewitching Spirit|Ahri - Inquisitive): terbuka di stream/).waitFor();
  await panel(0).getByRole('button', { name: 'Menang game', exact: true }).click();
  await overlay.locator('.ov-pips b.on').waitFor();
  await phoneA.getByRole('button', { name: 'Tambah 1, Budi' }).tap();
  await ovScore(0, 1);
  await shotOverlay('riftbound.png');
  await op.screenshot({ path: join(shots, 'control.png'), fullPage: true });
  await phoneA.screenshot({ path: join(shots, 'phone.png') });
  await phoneB.screenshot({ path: join(shots, 'phone-landscape.png') });
  step('spotlight dan game wins');

  server.kill('SIGTERM');
  await phoneA.getByText('Koneksi terputus').waitFor();
  assert.ok(await phoneA.getByRole('button', { name: 'Tambah 1, Budi' }).isDisabled());
  await overlay.locator('.ov-plate').first().waitFor();
  await boot();
  await phoneA.getByRole('button', { name: 'Tambah 1, Budi' }).tap();
  await ovScore(0, 2);
  await op.getByText('Tersambung', { exact: true }).waitFor();
  await panel(0).getByRole('button', { name: '−1' }).click();
  await ovScore(0, 1);
  step('server restart: skor bertahan, semua tersambung lagi, operator tetap masuk');

  if (process.platform !== 'win32') {
    server.kill('SIGSTOP'); // jaringan membisu tanpa menutup koneksi, seperti Wi-Fi putus
    await phoneA.getByText('Koneksi terputus').waitFor({ timeout: 13_000 });
    server.kill('SIGCONT');
    await phoneA.getByRole('button', { name: 'Tambah 1, Budi' }).tap();
    await ovScore(0, 2);
    step('jaringan membisu terdeteksi lalu pulih');
  }

  // Budi sudah punya satu game win, jadi ganti permainan harus ditanyakan dulu.
  await op.getByRole('button', { name: 'Flesh and Blood' }).click();
  await op.getByRole('button', { name: 'Batal' }).click();
  assert.equal(await op.locator('.control').getAttribute('data-game'), 'riftbound');
  await op.getByRole('button', { name: 'Flesh and Blood' }).click();
  await op.getByRole('button', { name: 'Ganti permainan' }).click();
  await phoneA.getByText('Meja sedang memainkan Flesh and Blood').waitFor();
  await phoneA.getByRole('link', { name: 'Buka skor Flesh and Blood' }).tap();
  const minus = phoneA.getByRole('button', { name: 'Kurangi 1, Budi' });
  const press = async (x = 0) => { const b = (await minus.boundingBox())!; await phoneA.mouse.move(b.x + b.width / 2 + x, b.y + b.height / 2); };
  await press();
  await phoneA.mouse.down();
  await phoneA.waitForTimeout(700);
  await phoneA.mouse.up();
  await Promise.all([ovScore(0, 35), ovScore(1, 40)]);
  step('tahan tombol mengurangi tepat 5');

  // Dua pemain menyentuh satu HP bersamaan, lalu satu jari ditahan dan digeser keluar tombol.
  const cdp = await phoneA.context().newCDPSession(phoneA);
  const at = async (label: string, id: number, dy = 0) => { const b = (await phoneA.getByRole('button', { name: label }).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 + dy, id }; };
  const touch = (type: string, touchPoints: object[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints } as never);
  const [one, two] = [await at('Kurangi 1, Budi', 1), await at('Kurangi 1, Maximilian', 2)];
  await touch('touchStart', [one]);
  await touch('touchStart', [one, two]);
  await touch('touchEnd', [two]);
  await touch('touchEnd', []);
  await Promise.all([ovScore(0, 34), ovScore(1, 39)]);
  await touch('touchStart', [one]);
  await touch('touchMove', [{ ...one, x: one.x + 160 }]);
  await phoneA.waitForTimeout(700);
  await touch('touchEnd', []);
  await phoneA.waitForTimeout(150);
  await ovScore(0, 34);
  await minus.press('Enter');
  await ovScore(0, 33);
  step('dua jari sekaligus terhitung, geser keluar membatalkan, keyboard tetap jalan');

  // HP mengubah skor saat operator sedang mengetik.
  const life = op.locator('.big-score input').first();
  await life.click();
  await life.pressSequentially('2');
  await minus.tap();
  await ovScore(0, 32);
  await life.pressSequentially('5');
  await life.press('Enter');
  await ovScore(0, 25);
  await minus.tap();
  await ovScore(0, 24);
  await op.getByRole('button', { name: 'Undo' }).click();
  await ovScore(0, 31); // isian operator batal, ketukan HP tetap terhitung
  step('isian operator tidak ditimpa ketukan HP');
  await pick(0, 0, 'Bravo');
  await pick(1, 0, 'Arakni');
  await shotOverlay('fab.png');
  await phoneA.screenshot({ path: join(shots, 'phone-fab.png') });
  step('FAB mulai dari 40');

  await op.getByRole('button', { name: 'Duel Masters' }).click();
  await ovScore(0, 5);
  await op.getByRole('button', { name: 'Magic: The Gathering' }).click();
  await ovScore(0, 20);
  await op.locator('.control[data-game=mtg]').waitFor();
  await op.locator('.panel > .gallery').getByRole('searchbox').fill('Sol Ring');
  await op.locator('.panel > .gallery .cards li').filter({ hasText: /^Sol Ring/ }).locator('button').first().click();
  await overlay.locator('.ov-spot.in img').waitFor({ timeout: 15_000 });
  await shotOverlay('mtg.png');
  step('MTG: pencarian Scryfall dan spotlight');
  if (process.env.E2E_REAL) {
    const gallery = op.locator('.panel > .gallery');
    await gallery.getByRole('searchbox').fill('');
    await gallery.getByRole('button', { name: 'Merah' }).click();
    await gallery.getByRole('button', { name: 'Hijau' }).click();
    await gallery.locator('.cards li').nth(20).waitFor({ timeout: 15000 });
    assert.equal(await gallery.locator('.colors button[aria-pressed=true] img').count(), 2);
    await op.screenshot({ path: join(shots, 'filter-mtg.png') });
    await gallery.getByRole('button', { name: 'Hapus filter' }).click();
    step('filter warna MTG tanpa mengetik nama');
  }
  // Satu gambar gagal dimuat tidak boleh mengosongkan kartu berikutnya.
  const png2 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const [bad, good] = await Promise.all(['Gagal', 'Bagus'].map(async (name) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ game: 'mtg', kind: 'card', name })) f.append(k, v);
    f.append('file', new Blob([new Uint8Array(png2)]), 'a.png');
    return (await fetch(`${base}/api/upload`, { method: 'POST', body: f, headers: { 'x-pin': '424242' } })).json();
  }));
  await overlay.route(`**${bad.image.split('?')[0]}*`, (route) => route.abort());
  const pickCard = async (name: string) => { await op.locator('.panel > .gallery').getByRole('searchbox').fill(name); await op.locator('.panel > .gallery .cards').getByRole('button', { name }).click(); };
  await pickCard('Gagal');
  await overlay.locator('.ov-spot p', { hasText: 'Gagal' }).waitFor();
  await pickCard('Bagus');
  await overlay.locator(`.ov-spot img[src="${good.image}"]`).waitFor();
  step('gambar gagal diganti nama kartu, kartu berikutnya tetap tampil');
  await op.getByRole('button', { name: 'Tutup kartu', exact: true }).last().click();
  await overlay.locator('.ov-spot:not(.in) .ov-back').waitFor();
  step('spotlight berbalik menjadi belakang kartu');

  await op.getByLabel('Format').selectOption('commander');
  await overlay.locator('.multi .side-3 .ov-score span', { hasText: /^40$/ }).waitFor();
  await phoneB.goto(`${base}/score/mtg`);
  await phoneB.getByRole('button', { name: 'Kurangi 1, Pemain 4' }).tap();
  await ovScore(3, 39);
  await shotOverlay('commander.png');
  await phoneA.goto(`${base}/score/mtg`);
  await phoneA.locator('.score.n4').waitFor();
  await phoneA.screenshot({ path: join(shots, 'phone-4.png') });
  step('Commander: empat pemain di overlay dan HP');

  // HP adalah perangkat utama: tidak boleh ada yang keluar layar atau angka yang menimpa tombol.
  for (let i = 0; i < 65; i++) await op.getByRole('button', { name: '+1', exact: true }).first().click();
  for (const [width, height] of [[320, 568], [390, 664], [568, 320], [740, 360]]) {
    await phoneA.setViewportSize({ width, height });
    await phoneA.waitForTimeout(150);
    const bad = await phoneA.evaluate(() => {
      const out: string[] = [];
      const root = document.documentElement;
      if (root.scrollWidth > innerWidth + 1 || root.scrollHeight > innerHeight + 1) out.push(`halaman ${root.scrollWidth}x${root.scrollHeight}`);
      for (const o of document.querySelectorAll('output')) {
        const range = document.createRange();
        range.selectNodeContents(o);
        const t = range.getBoundingClientRect();
        for (const b of o.parentElement!.querySelectorAll('button')) {
          const r = b.getBoundingClientRect();
          if (r.height < 44 || r.width < 44) out.push(`tombol ${Math.round(r.width)}x${Math.round(r.height)}`);
          if (t.left < r.right - 1 && t.right > r.left + 1 && t.top < r.bottom - 8 && t.bottom > r.top + 8) out.push(`angka ${o.textContent} menimpa tombol`);
        }
      }
      return out;
    });
    assert.deepEqual(bad, [], `${width}x${height}`);
  }
  step('halaman skor pas di HP kecil, besar, tegak, dan mendatar');

  const op2 = await open('/control', 1366, 768);
  await op2.getByLabel('PIN').fill('424242');
  await op2.getByRole('button', { name: 'Masuk' }).click();
  await op2.getByLabel('Nama event').fill('Dari laptop 2');
  await op2.getByLabel('Nama event').press('Enter');
  await op.waitForFunction(() => [...document.querySelectorAll('input')].some((i) => i.value === 'Dari laptop 2'));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const logo = { name: 'logo.png', mimeType: 'image/png', buffer: png };
  await Promise.all([op.getByLabel(/^Logo toko/).setInputFiles(logo), op2.getByLabel(/^Logo toko/).setInputFiles(logo)]);
  await Promise.all([op, op2, overlay].map((p) => p.locator('.logos li, .ov-logos > div').nth(1).waitFor()));
  const logos = await Promise.all([op, op2, overlay].map((p) => p.locator('.logos li img, .ov-logos img').evaluateAll((l) => l.map((i) => i.getAttribute('src')).join())));
  assert.equal(new Set(logos).size, 1);
  await op2.locator('.panel > .gallery').getByRole('searchbox').fill('Kartu Laptop');
  await op.getByText('Upload gambar sendiri').click();
  await op.getByLabel('Nama kartu baru').fill('Kartu Laptop Satu');
  await op.getByLabel('File gambar').setInputFiles(logo);
  await op.getByRole('button', { name: 'Upload gambar' }).click();
  await op2.locator('.panel > .gallery .cards li', { hasText: 'Kartu Laptop Satu' }).waitFor();
  step('dua laptop operator: isian, logo, dan galeri selalu sama');

  // Jendela yang bukan 16:9 tidak boleh menyisakan ruang kosong di kanan.
  await overlay.setViewportSize({ width: 1700, height: 700 });
  await overlay.waitForTimeout(200);
  const gap = await overlay.evaluate(() => innerWidth * 0.75 - Math.max(...[...document.querySelectorAll('.ov-plate')].map((e) => e.getBoundingClientRect().right)));
  assert.ok(Math.abs(gap) < 1, `papan pemain meleset ${gap}px dari 3/4 layar`);
  step('papan pemain tepat 3/4 lebar, juga di jendela yang bukan 16:9');
  assert.deepEqual(errors, []);
  step('tanpa error JavaScript');
} finally {
  await browser.close();
  if (process.platform !== 'win32') server.kill('SIGCONT');
  server.kill();
  rmSync(data, { recursive: true, force: true });
}
