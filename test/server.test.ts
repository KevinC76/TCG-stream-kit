import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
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
