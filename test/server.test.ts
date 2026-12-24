import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp } from '../server/app.ts';
import { Cards } from '../server/cards.ts';
import { Store, loadPin } from '../server/store.ts';

const PIN = '123456';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function start(t: TestContext, dir = mkdtempSync(join(tmpdir(), 'overlay-'))) {
  const { app } = await createApp({ dataDir: dir, pin: PIN, port: 0 });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const port = (app.server.address() as AddressInfo).port;
  t.after(async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); });
  return { app, dir, host: `127.0.0.1:${port}` };
}

async function client(host: string) {
  const ws = new WebSocket(`ws://${host}/ws`);
  const inbox: any[] = [];
  const waiting: (() => void)[] = [];
  ws.onmessage = (e) => { inbox.push(JSON.parse(e.data)); waiting.splice(0).forEach((f) => f()); };
  const until = async (match: (m: any) => boolean) => {
    const deadline = Date.now() + 3000;
    for (;;) {
      const i = inbox.findIndex(match);
      if (i >= 0) return inbox.splice(0, i + 1).at(-1);
      if (Date.now() > deadline) throw new Error('pesan tidak datang');
      await Promise.race([new Promise<void>((r) => waiting.push(r)), new Promise((r) => setTimeout(r, 200))]);
    }
  };
  const send = (m: unknown) => ws.send(JSON.stringify(m));
  await until((m) => m.type === 'state');
  return { ws, send, until, close: () => ws.close() };
}
const score = (delta: number, side = 0) => ({ type: 'action', action: { type: 'score', game: 'riftbound', side, delta } });

test('dua HP dan overlay menerima skor yang sama', async (t) => {
  const { host } = await start(t);
  const [a, b, overlay] = await Promise.all([client(host), client(host), client(host)]);
  a.send(score(2));
  await b.until((m) => m.state?.boards.riftbound.scores[0] === 2);
  b.send(score(3, 1));
  const m = await overlay.until((m) => m.state?.boards.riftbound.scores[1] === 3);
  assert.deepEqual(m.state.boards.riftbound.scores.slice(0, 2), [2, 3]);
  [a, b, overlay].forEach((c) => c.close());
});

test('ketukan bersamaan tidak ada yang hilang', async (t) => {
  const { host } = await start(t);
  const [a, b] = await Promise.all([client(host), client(host)]);
  for (let i = 0; i < 25; i++) { a.send(score(1)); b.send(score(1)); }
  await a.until((m) => m.state?.boards.riftbound.scores[0] === 50);
  a.close(); b.close();
});

test('aksi operator butuh PIN, dan undo bekerja', async (t) => {
  const { host } = await start(t);
  const c = await client(host);
  const rename = { type: 'action', action: { type: 'setName', seat: 0, name: 'Budi' } };
  c.send(rename);
  await c.until((m) => m.type === 'error');
  c.send({ type: 'auth', pin: '000000' });
  assert.equal((await c.until((m) => m.type === 'auth')).ok, false);
  c.send({ type: 'auth', pin: PIN });
  assert.equal((await c.until((m) => m.type === 'auth')).ok, true);
  c.send(rename);
  await c.until((m) => m.state?.names[0] === 'Budi');
  c.send({ type: 'undo' });
  await c.until((m) => m.state?.names[0] === 'Pemain 1');
  c.close();
});

test('tebakan PIN dikunci setelah delapan kali', async (t) => {
  const { host } = await start(t);
  const c = await client(host);
  for (let i = 0; i < 8; i++) c.send({ type: 'auth', pin: `x${i}` });
  c.send({ type: 'auth', pin: PIN });
  const m = await c.until((m) => m.type === 'auth' && /Terlalu banyak/.test(m.message ?? ''));
  assert.equal(m.ok, false);
  c.close();
});

test('skor kembali setelah server restart', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'overlay-'));
  const first = await createApp({ dataDir: dir, pin: PIN, port: 0 });
  first.store.dispatch({ type: 'score', game: 'riftbound', side: 0, delta: 6 });
  await first.app.close();
  const { host } = await start(t, dir);
  const res = new WebSocket(`ws://${host}/ws`);
  const m: any = await new Promise((r) => { res.onmessage = (e) => r(JSON.parse(e.data)); });
  assert.equal(m.state.boards.riftbound.scores[0], 6);
  res.close();
});

test('state rusak disalin dan server tetap hidup', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'overlay-'));
  writeFileSync(join(dir, 'state.json'), '{rusak');
  await start(t, dir);
  assert.ok(readdirSync(dir).some((f) => f.includes('.rusak-')));
});

test('pesan ngawur tidak menjatuhkan server', async (t) => {
  const { host } = await start(t);
  const c = await client(host);
  c.ws.send('bukan json');
  for (const m of [null, 1, { type: 'action' }, { type: 'action', action: null }, { type: 'auth', pin: {} }]) c.send(m);
  c.send(score(1));
  await c.until((m) => m.state?.boards.riftbound.scores[0] === 1);
  c.close();
});

test('upload: PIN wajib, isi file diperiksa, gambar dilayani', async (t) => {
  const { host } = await start(t);
  const post = (bytes: Buffer, pin?: string) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ game: 'duel-masters', kind: 'card', name: 'Bolshack Dragon' })) f.append(k, v);
    f.append('file', new Blob([new Uint8Array(bytes)]), '../../a.png');
    return fetch(`http://${host}/api/upload`, { method: 'POST', body: f, headers: pin ? { 'x-pin': pin } : {} });
  };
  assert.equal((await post(PNG)).status, 401);
  assert.equal((await post(Buffer.from('<svg onload=alert(1)>'), PIN)).status, 400);
  const card = await (await post(PNG, PIN)).json();
  assert.equal((await fetch(`http://${host}${card.image}`)).status, 200);
  const found = await (await fetch(`http://${host}/api/cards/duel-masters?q=bolshack`)).json();
  assert.equal(found[0].name, 'Bolshack Dragon');
  assert.equal((await fetch(`http://${host}/img/uploads/index.json`)).status, 404);
});

test('origin situs lain ditolak', async (t) => {
  const { host } = await start(t);
  assert.equal((await fetch(`http://${host}/api/info`, { headers: { origin: 'https://evil.test' } })).status, 403);
  assert.equal((await fetch(`http://${host}/api/info`, { headers: { origin: `http://${host}` } })).status, 200);
});

test('ketukan beruntun digabung, dan flush menyimpan yang terakhir', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'overlay-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new Store(dir);
  for (let i = 0; i < 30; i++) store.dispatch({ type: 'score', game: 'riftbound', side: 0, delta: 1 });
  assert.equal(existsSync(join(dir, 'state.json')), false);
  await store.flush();
  assert.equal(new Store(dir).state.boards.riftbound.scores[0], 30);
});

const send = (host: string, fields: Record<string, string>, bytes = PNG) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  f.append('file', new Blob([new Uint8Array(bytes)]), 'gambar.png');
  return fetch(`http://${host}/api/upload`, { method: 'POST', body: f, headers: { 'x-pin': PIN } });
};

test('upload bersamaan dari dua laptop: semua tersimpan, tidak ada yang bentrok', async (t) => {
  const { host, dir } = await start(t);
  const other = await client(host);
  const cards = await Promise.all(Array.from({ length: 20 }, async (_, i) => (await send(host, { game: 'fab', kind: 'card', name: `Kartu ${i}` })).json()));
  assert.equal(new Set(cards.map((c) => c.id)).size, 20);
  assert.equal(new Set(cards.map((c) => c.image)).size, 20);
  assert.deepEqual(await Promise.all(cards.map(async (c) => (await fetch(`http://${host}${c.image}`)).status)), Array(20).fill(200));
  assert.equal((await (await fetch(`http://${host}/api/cards/fab?q=kartu`)).json()).length, 20);
  assert.ok((await other.until((m) => m.library > 0)).library, 'laptop lain diberi tahu');
  assert.deepEqual(readdirSync(join(dir, 'tmp')), []);
  other.close();
});

test('logo dari dua laptop bersamaan: semua masuk, maksimal enam', async (t) => {
  const { host } = await start(t);
  const [a, b] = await Promise.all([client(host), client(host)]);
  const all = await Promise.all(Array.from({ length: 8 }, () => send(host, { kind: 'logo' })));
  assert.deepEqual(all.map((r) => r.status).sort(), [200, 200, 200, 200, 200, 200, 400, 400]);
  const [la, lb] = await Promise.all([a, b].map(async (c) => (await c.until((m) => m.state?.logos.length === 6)).state.logos));
  assert.deepEqual(la, lb);
  for (const url of la) assert.equal((await fetch(`http://${host}${url}`)).status, 200);
  a.close(); b.close();
});

test('upload rusak tidak menghentikan upload berikutnya', async (t) => {
  const { host } = await start(t);
  const [bad, good] = await Promise.all([send(host, { kind: 'logo' }, Buffer.from('bukan gambar')), send(host, { kind: 'logo' })]);
  assert.deepEqual([bad.status, good.status], [400, 200]);
});

test('dua operator menekan + round wins bersamaan: keduanya terhitung', async (t) => {
  const { host } = await start(t);
  const [a, b] = await Promise.all([client(host), client(host)]);
  for (const c of [a, b]) { c.send({ type: 'auth', pin: PIN }); await c.until((m) => m.type === 'auth'); }
  for (const c of [a, b]) c.send({ type: 'action', action: { type: 'addWins', field: 'roundWins', side: 0, delta: 1 } });
  await a.until((m) => m.state?.roundWins[0] === 2);
  await b.until((m) => m.state?.roundWins[0] === 2);
  a.close(); b.close();
});

test('filter warna: semua warna yang dipilih harus ada di kartu', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'overlay-'));
  mkdirSync(join(dir, 'cards'));
  const make = (name: string, colors: string[]) => ({ id: name, name, kind: 'card', detail: '', source: null, colors });
  writeFileSync(join(dir, 'cards', 'riftbound.json'), JSON.stringify([make('A', ['fury']), make('B', ['fury', 'mind']), make('C', ['colorless'])]));
  const { host } = await start(t, dir);
  const names = async (colors: string) => (await (await fetch(`http://${host}/api/cards/riftbound?colors=${colors}`)).json()).map((c: any) => c.name);
  assert.deepEqual(await names('fury'), ['A', 'B']);
  assert.deepEqual(await names('fury,mind'), ['B']);
  assert.deepEqual(await names('colorless'), ['C']);
  assert.deepEqual(await names('ngawur'), ['A', 'B', 'C']);
  assert.equal((await fetch(`http://${host}/img/icon/riftbound/..%2f..%2fconfig`)).status, 404);
});

test('file data yang rusak tidak menghalangi server menyala', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'overlay-'));
  for (const d of ['cards', 'cache', 'uploads']) mkdirSync(join(dir, d));
  for (const f of ['cards/fab.json', 'cache/mtg.json', 'uploads/index.json', 'config.json', 'state.json']) writeFileSync(join(dir, f), f === 'cards/fab.json' ? '' : '[{"id":');
  const { host } = await start(t, dir);
  assert.equal((await fetch(`http://${host}/api/cards/fab?q=a`)).status, 200);
  const pin = process.env.OVERLAY_PIN;
  delete process.env.OVERLAY_PIN;
  assert.match(loadPin(dir), /^\d{6}$/);
  if (pin) process.env.OVERLAY_PIN = pin;
});

test('undo hanya membatalkan aksi operator; ketukan pemain tetap terhitung', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'overlay-'));
  const store = new Store(dir);
  t.after(async () => { await store.flush(); rmSync(dir, { recursive: true, force: true }); });
  const tap = (side: number, delta = 1) => store.dispatch({ type: 'score', game: 'riftbound', side, delta }, true);
  const scores = () => store.state.boards.riftbound.scores.slice(0, 2);

  tap(0);
  assert.equal(store.canUndo, false);
  store.dispatch({ type: 'setName', seat: 0, name: 'Budi' });
  store.dispatch({ type: 'setNumber', field: 'target', value: 8 }); // tidak mengubah apa pun
  for (let i = 0; i < 300; i++) tap(i % 2);
  store.undo();
  assert.equal(store.state.names[0], 'Pemain 1');
  assert.deepEqual(scores(), [151, 150]);
  assert.equal(store.canUndo, false);

  // Ketukan ikut pemainnya walau sisi ditukar, dan bertahan setelah beberapa kali Undo.
  store.dispatch({ type: 'setScore', game: 'riftbound', side: 0, value: 10 });
  store.dispatch({ type: 'swapSides' });
  tap(0, 2);
  assert.deepEqual(scores(), [152, 10]);
  store.undo();
  assert.deepEqual(scores(), [10, 152]);
  tap(0, -3);
  store.undo();
  assert.deepEqual(scores(), [148, 152]);

  // Ketukan operator sendiri yang beruntun adalah satu langkah.
  for (let i = 0; i < 5; i++) store.dispatch({ type: 'score', game: 'riftbound', side: 0, delta: 1 });
  tap(0);
  store.undo();
  assert.deepEqual(scores(), [149, 152]);

  // Pindah game lalu dibatalkan: ketukan di game itu tidak hilang.
  store.dispatch({ type: 'setGame', game: 'fab' });
  store.dispatch({ type: 'score', game: 'fab', side: 0, delta: -4 }, true);
  store.undo();
  assert.equal(store.state.game, 'riftbound');
  assert.equal(store.state.boards.fab.scores[0], 36);
});

test('undo lewat WebSocket membedakan HP dan operator', async (t) => {
  const { host } = await start(t);
  const [op, phone] = await Promise.all([client(host), client(host)]);
  op.send({ type: 'auth', pin: PIN });
  await op.until((m) => m.type === 'auth');
  op.send(score(5));
  await phone.until((m) => m.state?.boards.riftbound.scores[0] === 5);
  phone.send(score(1));
  await op.until((m) => m.state?.boards.riftbound.scores[0] === 6);
  op.send({ type: 'undo' });
  const m = await phone.until((m) => m.state?.boards.riftbound.scores[0] === 1);
  assert.equal(m.canUndo, false);
  op.close(); phone.close();
});

test('upload terpotong atau terlalu besar selalu ditolak', async (t) => {
  const { host } = await start(t);
  const half = await send(host, { kind: 'logo' }, PNG.subarray(0, 40));
  assert.equal(half.status, 400);
  assert.equal((await send(host, { kind: 'logo' }, Buffer.from([0xff, 0xd8, 0xff]))).status, 400);
  const big = Buffer.concat([PNG, Buffer.alloc(12.6 * 1024 * 1024)]);
  assert.deepEqual(await Promise.all([1, 2, 3].map(async () => (await send(host, { kind: 'logo' }, big)).status)), [413, 413, 413]);
});

test('Scryfall macet: pencarian yang ditinggalkan dilewati, lalu cache lokal langsung dipakai', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'overlay-'));
  mkdirSync(join(dir, 'cache'));
  writeFileSync(join(dir, 'cache', 'mtg.json'), JSON.stringify([{ id: 'x', name: 'Sol Ring', kind: 'card', detail: '', source: null, colors: ['c'] }]));
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => { calls++; await new Promise((r) => setTimeout(r, 100)); throw new Error('timeout'); }) as typeof fetch;
  t.after(() => { globalThis.fetch = real; rmSync(dir, { recursive: true, force: true }); });
  const cards = new Cards(dir);
  const began = Date.now();
  const results = await Promise.all(['so', 'sol', 'sol r', 'sol ri', 'sol ring'].map((q, i) => cards.search('mtg', q, 'card', [], () => i > 0 && i < 4)));
  assert.equal(results[4][0].name, 'Sol Ring');
  assert.equal(calls, 1);
  assert.ok(Date.now() - began < 1500);
});

test('apostrof melengkung dari keyboard HP tetap menemukan kartu', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'overlay-'));
  mkdirSync(join(dir, 'cards'));
  writeFileSync(join(dir, 'cards', 'fab.json'), JSON.stringify([{ id: 'a', name: "Aspirant's Climb", kind: 'card', detail: '', source: 'https://', colors: [] }]));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cards = new Cards(dir);
  assert.equal(cards.thumbnail('fab', 'a'), null);
  return cards.search('fab', 'aspirant’s', null).then((l) => assert.equal(l.length, 1));
});
