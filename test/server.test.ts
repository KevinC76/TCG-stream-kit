import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp } from '../server/app.ts';
import { Store } from '../server/store.ts';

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

test('dua logo bersamaan: semua layar sepakat pada satu logo yang bisa dibuka', async (t) => {
  const { host } = await start(t);
  const [a, b] = await Promise.all([client(host), client(host)]);
  const urls = await Promise.all([1, 2].map(async () => (await (await send(host, { kind: 'logo' })).json()).url));
  assert.notEqual(urls[0], urls[1]);
  const last = async (c: typeof a) => { await c.until((m) => m.state?.logo); return (await c.until((m) => m.state?.logo)).state.logo; };
  const [la, lb] = [await last(a), await last(b)];
  assert.equal(la, lb);
  assert.ok(urls.includes(la));
  assert.equal((await fetch(`http://${host}${la}`)).status, 200);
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
