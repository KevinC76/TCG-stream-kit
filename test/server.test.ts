import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect, type AddressInfo } from 'node:net';
import { createApp } from '../server/app.ts';
import { Cards } from '../server/cards.ts';
import { nodeProblem } from '../server/node-version.ts';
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
      if (Date.now() > deadline) throw new Error('message did not arrive');
      await Promise.race([new Promise<void>((r) => waiting.push(r)), new Promise((r) => setTimeout(r, 200))]);
    }
  };
  const send = (m: unknown) => ws.send(JSON.stringify(m));
  await until((m) => m.type === 'state');
  return { ws, send, until, close: () => ws.close() };
}
const score = (delta: number, side = 0) => ({ type: 'action', action: { type: 'score', game: 'riftbound', side, delta } });

test('two phones and the overlay get the same score', async (t) => {
  const { host } = await start(t);
  const [a, b, overlay] = await Promise.all([client(host), client(host), client(host)]);
  a.send(score(2));
  await b.until((m) => m.state?.boards.riftbound.scores[0] === 2);
  b.send(score(3, 1));
  const m = await overlay.until((m) => m.state?.boards.riftbound.scores[1] === 3);
  assert.deepEqual(m.state.boards.riftbound.scores.slice(0, 2), [2, 3]);
  [a, b, overlay].forEach((c) => c.close());
});

test('no simultaneous tap is lost', async (t) => {
  const { host } = await start(t);
  const [a, b] = await Promise.all([client(host), client(host)]);
  for (let i = 0; i < 25; i++) { a.send(score(1)); b.send(score(1)); }
  await a.until((m) => m.state?.boards.riftbound.scores[0] === 50);
  a.close(); b.close();
});

test('operator actions need the PIN, and undo works', async (t) => {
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
  await c.until((m) => m.state?.names[0] === 'Player 1');
  c.close();
});

test('PIN guesses are locked after eight tries', async (t) => {
  const { host } = await start(t);
  const c = await client(host);
  for (let i = 0; i < 8; i++) c.send({ type: 'auth', pin: `x${i}` });
  c.send({ type: 'auth', pin: PIN });
  const m = await c.until((m) => m.type === 'auth' && /Too many/.test(m.message ?? ''));
  assert.equal(m.ok, false);
  c.close();
});

test('the score survives a server restart', async (t) => {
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

test('damaged state is copied and the server stays up', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'overlay-'));
  writeFileSync(join(dir, 'state.json'), '{corrupt');
  await start(t, dir);
  assert.ok(readdirSync(dir).some((f) => f.includes('.corrupt-')));
});

test('garbage messages do not crash the server', async (t) => {
  const { host } = await start(t);
  const c = await client(host);
  c.ws.send('not json');
  for (const m of [null, 1, { type: 'action' }, { type: 'action', action: null }, { type: 'auth', pin: {} }]) c.send(m);
  c.send(score(1));
  await c.until((m) => m.state?.boards.riftbound.scores[0] === 1);
  c.close();
});

test('upload: PIN required, content checked, image served', async (t) => {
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

test('origins of other sites are refused', async (t) => {
  const { host } = await start(t);
  assert.equal((await fetch(`http://${host}/api/info`, { headers: { origin: 'https://evil.test' } })).status, 403);
  assert.equal((await fetch(`http://${host}/api/info`, { headers: { origin: `http://${host}` } })).status, 200);
});

test('quick taps are combined, and flush saves the last one', async (t) => {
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
  f.append('file', new Blob([new Uint8Array(bytes)]), 'image.png');
  return fetch(`http://${host}/api/upload`, { method: 'POST', body: f, headers: { 'x-pin': PIN } });
};

test('simultaneous uploads from two laptops: all stored, none clash', async (t) => {
  const { host, dir } = await start(t);
  const other = await client(host);
  const cards = await Promise.all(Array.from({ length: 20 }, async (_, i) => (await send(host, { game: 'fab', kind: 'card', name: `Card ${i}` })).json()));
  assert.equal(new Set(cards.map((c) => c.id)).size, 20);
  assert.equal(new Set(cards.map((c) => c.image)).size, 20);
  assert.deepEqual(await Promise.all(cards.map(async (c) => (await fetch(`http://${host}${c.image}`)).status)), Array(20).fill(200));
  assert.equal((await (await fetch(`http://${host}/api/cards/fab?q=card`)).json()).length, 20);
  assert.ok((await other.until((m) => m.library > 0)).library, 'the other laptop is told');
  assert.deepEqual(readdirSync(join(dir, 'tmp')), []);
  other.close();
});

test('logos from two laptops at once: all added, six maximum', async (t) => {
  const { host } = await start(t);
  const [a, b] = await Promise.all([client(host), client(host)]);
  const all = await Promise.all(Array.from({ length: 8 }, () => send(host, { kind: 'logo' })));
  assert.deepEqual(all.map((r) => r.status).sort(), [200, 200, 200, 200, 200, 200, 400, 400]);
  const [la, lb] = await Promise.all([a, b].map(async (c) => (await c.until((m) => m.state?.logos.length === 6)).state.logos));
  assert.deepEqual(la, lb);
  for (const url of la) assert.equal((await fetch(`http://${host}${url}`)).status, 200);
  a.close(); b.close();
});

test('a background upload is checked like the others and does not become a logo', async (t) => {
  const { host } = await start(t);
  const { url } = await (await send(host, { kind: 'background' })).json();
  assert.match(url, /^\/img\/uploads\/background-[\w-]+\.png$/);
  assert.equal((await fetch(`http://${host}${url}`)).status, 200);
  for (const bytes of [Buffer.from('<svg onload=alert(1)>'), PNG.subarray(0, 40)]) assert.equal((await send(host, { kind: 'background' }, bytes)).status, 400);
  const body = new FormData();
  body.append('kind', 'background'); body.append('file', new Blob([new Uint8Array(PNG)]), 'a.png');
  assert.equal((await fetch(`http://${host}/api/upload`, { method: 'POST', body })).status, 401);
  const c = await client(host);
  c.send({ type: 'auth', pin: PIN });
  await c.until((m) => m.type === 'auth');
  c.send({ type: 'action', action: { type: 'background', scene: 'all', background: { kind: 'picture', url, dark: 55 } } });
  const m = await c.until((m) => m.state?.scenes.backgrounds.all.url === url);
  assert.deepEqual(m.state.logos, []);
  c.close();
});

test('a bad upload does not block the next one', async (t) => {
  const { host } = await start(t);
  const [bad, good] = await Promise.all([send(host, { kind: 'logo' }, Buffer.from('not an image')), send(host, { kind: 'logo' })]);
  assert.deepEqual([bad.status, good.status], [400, 200]);
});

test('two operators pressing + round wins at once: both count', async (t) => {
  const { host } = await start(t);
  const [a, b] = await Promise.all([client(host), client(host)]);
  for (const c of [a, b]) { c.send({ type: 'auth', pin: PIN }); await c.until((m) => m.type === 'auth'); }
  for (const c of [a, b]) c.send({ type: 'action', action: { type: 'addWins', field: 'roundWins', side: 0, delta: 1 } });
  await a.until((m) => m.state?.roundWins[0] === 2);
  await b.until((m) => m.state?.roundWins[0] === 2);
  a.close(); b.close();
});

test('colour filter: the card must have every chosen colour', async (t) => {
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

test('damaged data files do not stop the server from starting', async (t) => {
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

test('undo reverts operator actions only; player taps still count', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'overlay-'));
  const store = new Store(dir);
  t.after(async () => { await store.flush(); rmSync(dir, { recursive: true, force: true }); });
  const tap = (side: number, delta = 1) => store.dispatch({ type: 'score', game: 'riftbound', side, delta }, true);
  const scores = () => store.state.boards.riftbound.scores.slice(0, 2);

  tap(0);
  assert.equal(store.canUndo, false);
  store.dispatch({ type: 'setName', seat: 0, name: 'Budi' });
  store.dispatch({ type: 'setNumber', field: 'target', value: 8 }); // changes nothing
  for (let i = 0; i < 300; i++) tap(i % 2);
  store.undo();
  assert.equal(store.state.names[0], 'Player 1');
  assert.deepEqual(scores(), [151, 150]);
  assert.equal(store.canUndo, false);

  // Taps follow the player across a side swap, and survive several Undos.
  store.dispatch({ type: 'setScore', game: 'riftbound', side: 0, value: 10 });
  store.dispatch({ type: 'swapSides' });
  tap(0, 2);
  assert.deepEqual(scores(), [152, 10]);
  store.undo();
  assert.deepEqual(scores(), [10, 152]);
  tap(0, -3);
  store.undo();
  assert.deepEqual(scores(), [148, 152]);

  // The operator's own quick taps are one step.
  for (let i = 0; i < 5; i++) store.dispatch({ type: 'score', game: 'riftbound', side: 0, delta: 1 });
  tap(0);
  store.undo();
  assert.deepEqual(scores(), [149, 152]);

  // Switching games and undoing it: taps in that game are not lost.
  store.dispatch({ type: 'setGame', game: 'fab' });
  store.dispatch({ type: 'score', game: 'fab', side: 0, delta: -4 }, true);
  store.undo();
  assert.equal(store.state.game, 'riftbound');
  assert.equal(store.state.boards.fab.scores[0], 36);
});

test('undo over WebSocket tells phones and the operator apart', async (t) => {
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

test('truncated or oversized uploads are always refused', async (t) => {
  const { host } = await start(t);
  const half = await send(host, { kind: 'logo' }, PNG.subarray(0, 40));
  assert.equal(half.status, 400);
  assert.equal((await send(host, { kind: 'logo' }, Buffer.from([0xff, 0xd8, 0xff]))).status, 400);
  const big = Buffer.concat([PNG, Buffer.alloc(12.6 * 1024 * 1024)]);
  assert.deepEqual(await Promise.all([1, 2, 3].map(async () => (await send(host, { kind: 'logo' }, big)).status)), [413, 413, 413]);
});

test('Scryfall stalls: abandoned searches are skipped, then the local cache is used right away', async (t) => {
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

test('curly apostrophes from phone keyboards still find cards', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'overlay-'));
  mkdirSync(join(dir, 'cards'));
  writeFileSync(join(dir, 'cards', 'fab.json'), JSON.stringify([{ id: 'a', name: "Aspirant's Climb", kind: 'card', detail: '', source: 'https://', colors: [] }]));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cards = new Cards(dir);
  assert.equal(cards.thumbnail('fab', 'a'), null);
  return cards.search('fab', 'aspirant’s', null).then((l) => assert.equal(l.length, 1));
});

test('a hero video lives in the store folder: PIN, file type, reuse, restart, unlink and missing files', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'overlay-'));
  const { host } = await start(t, dir);
  const op = await client(host);
  op.send({ type: 'auth', pin: PIN });
  await op.until((m) => m.type === 'auth' && m.ok);
  op.send({ type: 'action', action: { type: 'setGame', game: 'fab' } });
  op.send({ type: 'action', action: { type: 'setCard', slot: 'characters', seat: 1, card: { id: 'viserai/1', name: 'Viserai', image: null } } });
  await op.until((m) => m.state?.boards.fab.characters[1]);
  const url = `http://${host}/api/motion/fab/${encodeURIComponent('viserai/1')}`;
  const send = (bytes: Buffer, pin = PIN) => { const body = new FormData(); body.append('file', new Blob([new Uint8Array(bytes)]), 'Viserai: 1?.mp4'); return fetch(url, { method: 'POST', body, headers: { 'x-pin': pin } }); };
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(100, 1)]);
  const videos = () => readdirSync(join(dir, 'videos')).filter((f) => f !== 'heroes.json').sort();
  assert.equal((await send(mp4, 'nope')).status, 401);
  assert.equal((await send(PNG)).status, 400);
  assert.deepEqual([videos(), readdirSync(join(dir, 'tmp'))], [[], []]);
  assert.equal((await send(mp4)).status, 200);
  const first = (await op.until((m) => m.motions?.[1])).motions;
  assert.equal(first[0], null);
  assert.equal(first[1].focus, 71);
  const move = (focus: unknown) => fetch(url, { method: 'PATCH', body: JSON.stringify({ focus }), headers: { 'x-pin': PIN, 'content-type': 'application/json' } });
  assert.deepEqual([(await move(101)).status, (await move('5')).status, (await move(30)).status], [400, 400, 200]);
  await op.until((m) => m.motions?.[1]?.focus === 30);
  const part = await fetch(`http://${host}${first[1].url}`, { headers: { range: 'bytes=4-11' } });
  assert.deepEqual([part.status, await part.text()], [206, 'ftypisom']);
  assert.equal((await send(Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(100)]))).status, 200);
  const second = (await op.until((m) => m.motions?.[1] && m.motions[1].file !== first[1].file)).motions[1];
  assert.deepEqual([first[1].file, second.file, second.focus], ['Viserai 1.mp4', 'Viserai 1.webm', 71]);
  // The same file again is not stored twice; another video with that name gets its own.
  await send(mp4);
  await send(Buffer.concat([mp4, Buffer.alloc(5)]));
  assert.deepEqual(videos(), ['Viserai 1 (2).mp4', 'Viserai 1.mp4', 'Viserai 1.webm']);
  // Copied in by hand, then chosen from the list.
  writeFileSync(join(dir, 'videos', 'Own file.MP4'), mp4);
  writeFileSync(join(dir, 'videos', 'fake.mp4'), 'text');
  writeFileSync(join(dir, 'videos', 'notes.txt'), 'text');
  const list = () => fetch(`http://${host}/api/videos`, { headers: { 'x-pin': PIN } });
  assert.equal((await fetch(`http://${host}/api/videos`)).status, 401);
  assert.deepEqual((await (await list()).json()).files, ['fake.mp4', 'Own file.MP4', 'Viserai 1 (2).mp4', 'Viserai 1.mp4', 'Viserai 1.webm']);
  const choose = async (file: string) => (await fetch(url, { method: 'PATCH', body: JSON.stringify({ file }), headers: { 'x-pin': PIN, 'content-type': 'application/json' } })).status;
  assert.deepEqual([await choose('../state.json'), await choose('gone.mp4'), await choose('fake.mp4'), await choose('Own file.MP4')], [400, 400, 400, 200]);
  const own = (await op.until((m) => m.motions?.[1]?.file === 'Own file.MP4')).motions[1];
  assert.equal((await fetch(`http://${host}${own.url}`)).status, 200);
  for (const hidden of ['heroes.json', 'notes.txt']) assert.equal((await fetch(`http://${host}/img/videos/${hidden}`)).status, 404);
  assert.deepEqual(new Cards(dir).motion('fab', 'viserai/1'), own);
  assert.equal((await fetch(url, { method: 'DELETE' })).status, 401);
  assert.equal((await fetch(url, { method: 'DELETE', headers: { 'x-pin': PIN } })).status, 200);
  await op.until((m) => m.motions?.[1] === null);
  assert.equal(videos().length, 6);
  await choose('Own file.MP4');
  rmSync(join(dir, 'videos', 'Own file.MP4'));
  assert.equal(new Cards(dir).motion('fab', 'viserai/1'), null);
  op.close();
});

test('deck names find their card: exact, without punctuation, and without the title when only one fits', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'overlay-'));
  mkdirSync(join(dir, 'cards'));
  const cards = (game: string, list: [id: string, name: string, kind?: string][]) => writeFileSync(join(dir, 'cards', `${game}.json`), JSON.stringify(list.map(([id, name, kind = 'character']) => ({ id, name, kind, detail: '', source: 'https://images.example/x.png' }))));
  cards('fab', [['b1', 'Bravo, Showstopper'], ['k1', 'Kano'], ['k2', 'Kano, Dracai of Aether'], ['y1', 'Kayo, Armed and Dangerous'], ['y2', 'Kayo, Strong-arm'], ['s1', 'Snatch', 'card']]);
  cards('riftbound', [['j1', 'Jinx - Loose Cannon'], ['s', "Kai'Sa - Daughter of the Void"]]);
  cards('one-piece', [['OP05-060', 'Monkey.D.Luffy'], ['OP09-061', 'Monkey.D.Luffy'], ['OP05-098', 'Enel']]);
  const { host } = await start(t, dir);
  const post = async (body: unknown, pin: string | null = PIN) => {
    const res = await fetch(`http://${host}/api/decks`, { method: 'POST', headers: { 'content-type': 'application/json', ...(pin && { 'x-pin': pin }) }, body: JSON.stringify(body) });
    return { code: res.status, body: await res.json() as any };
  };
  const names = async (game: string, list: string[]) => { const { code, body } = await post({ game, names: list }); assert.equal(code, 200); return list.map((n) => body[n]?.name ?? null); };
  assert.deepEqual((await post({ game: 'fab', names: ['Bravo'] })).body, { Bravo: { name: 'Bravo, Showstopper', image: '/img/card/fab/b1' } });
  assert.deepEqual(await names('fab', ['Kano', 'KANO dracai of aether', 'Kayo', 'Snatch', '', '!!', 'Nobody']), ['Kano', 'Kano, Dracai of Aether', null, null, null, null, null]);
  assert.deepEqual(await names('riftbound', ['Jinx, Loose Cannon', 'jinx', 'Kaisa', 'Kai\u2019Sa - Daughter of the Void']), ['Jinx - Loose Cannon', 'Jinx - Loose Cannon', "Kai'Sa - Daughter of the Void", "Kai'Sa - Daughter of the Void"]);
  // Two Leaders share this name, so only the number decides.
  assert.deepEqual(await names('one-piece', ['Monkey.D.Luffy', 'Luffy (OP05-060)', 'op09-061', 'enel']), [null, 'Monkey.D.Luffy', 'Monkey.D.Luffy', 'Enel']);
  assert.equal((await post({ game: 'one-piece', names: ['OP09-061'] })).body['OP09-061'].image, '/img/card/one-piece/OP09-061');
  // A game whose decks are not cards, and names that are keys of every object.
  assert.deepEqual((await post({ game: 'mtg', names: ['Bravo'] })).body, { Bravo: null });
  assert.deepEqual(Object.keys((await post({ game: 'fab', names: ['__proto__', 'constructor'] })).body), ['__proto__', 'constructor']);

  for (const body of [null, {}, { game: 'constructor', names: ['a'] }]) assert.equal((await post(body)).code, 404);
  for (const list of ['Bravo', [], [5], [null], Array(201).fill('a'), ['x'.repeat(301)]]) assert.equal((await post({ game: 'fab', names: list })).code, 400);
  assert.equal((await post({ game: 'fab', names: ['x'.repeat(200_000)] })).code, 413);
  assert.equal((await post({ game: 'fab', names: ['Bravo'] }, null)).code, 401);
  assert.equal((await post({ game: 'fab', names: ['Bravo'] }, '000000')).code, 401);
});

test('the largest metagame, with long Japanese names, fits in one message', async (t) => {
  const { host } = await start(t);
  const op = await client(host);
  op.send({ type: 'auth', pin: PIN });
  await op.until((m) => m.type === 'auth' && m.ok);
  const rows = Array.from({ length: 80 }, (_, i) => ({ name: `${'龍'.repeat(57)}${i}`, count: 1, image: `/img/card/one-piece/${'x'.repeat(100)}`, colors: [] }));
  op.send({ type: 'action', action: { type: 'metagame', game: 'one-piece', rows } });
  assert.equal((await op.until((m) => m.state?.metagame)).state.metagame.rows.length, 80);
  op.close();
});

test('a website cannot lock the operator out, and a name that is not ours is refused', async (t) => {
  const { app } = await start(t);
  const get = (headers: Record<string, string>) => app.inject({ url: '/api/videos', headers });
  // What eight images on another site do: requests without a PIN.
  for (let i = 0; i < 12; i++) assert.equal((await get({})).statusCode, 401);
  assert.equal((await get({ 'x-pin': PIN })).statusCode, 200);
  for (let i = 0; i < 8; i++) assert.equal((await get({ 'x-pin': '000000' })).statusCode, 401);
  assert.equal((await get({ 'x-pin': PIN })).statusCode, 429);
  // A site that points its own name at this computer sends a matching Origin.
  for (const host of ['evil.example:3000', 'localhost.evil.example', '127.0.0.1.evil.example', `${hostname().split('.')[0]}.evil.example`]) assert.equal((await app.inject({ url: '/api/info', headers: { host, origin: `http://${host}` } })).statusCode, 403, host);
  const page = await app.inject({ url: '/score', headers: { host: 'evil.example:3000' } });
  assert.deepEqual([page.statusCode, page.headers['content-type']], [403, 'text/plain; charset=utf-8']);
  assert.match(page.body, /Use the address with numbers, for example http:\/\/\d/);
  const own = hostname().split('.')[0];
  for (const host of ['localhost:3000', '192.168.1.7:3000', '[::1]:3000', `${own}:3000`, `${own}.local:3000`, `${own}.lan:3000`, `${own}.fritz.box:3000`]) {
    const res = await app.inject({ url: '/api/info', headers: { host, origin: `http://${host.toLowerCase()}` } });
    assert.deepEqual([res.statusCode, res.headers['x-content-type-options'], res.headers['content-security-policy']], [200, 'nosniff', "frame-ancestors 'self'"], host);
  }
});

test('a phone that floods the server loses its extra taps, the others keep theirs', async (t) => {
  const { host } = await start(t);
  const [flood, player] = await Promise.all([client(host), client(host)]);
  for (let i = 0; i < 500; i++) flood.send(score(1));
  player.send(score(1, 1));
  const { state } = await player.until((m) => m.state?.boards.riftbound.scores[1] === 1);
  assert.ok(state.boards.riftbound.scores[0] >= 80 && state.boards.riftbound.scores[0] < 140, `${state.boards.riftbound.scores[0]} taps counted`);
  flood.close(); player.close();
});

test('a connection that never reads is closed before it fills the memory', async (t) => {
  const { app, host } = await start(t);
  const deaf = connect(Number(host.split(':')[1]), '127.0.0.1');
  deaf.on('error', () => {});
  deaf.write(`GET /ws HTTP/1.1\r\nHost: ${host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${Buffer.alloc(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
  await new Promise((r) => deaf.once('data', r));
  deaf.pause();
  const op = await client(host);
  op.send({ type: 'auth', pin: PIN });
  await op.until((m) => m.type === 'auth' && m.ok);
  const sockets = () => app.websocketServer.clients.size;
  assert.equal(sockets(), 2);
  const rows = (n: number) => Array.from({ length: 80 }, (_, i) => ({ name: `${'龍'.repeat(55)}${n}-${i}`, count: 1, image: null, colors: [] }));
  for (let n = 0; n < 400 && sockets() === 2; n++) { op.send({ type: 'action', action: { type: 'metagame', game: 'one-piece', rows: rows(n) } }); await op.until((m) => m.state?.metagame?.rows.some((r: any) => r.name.endsWith(`${n}-0`))); }
  assert.equal(sockets(), 1);
  op.close(); deaf.destroy();
});

test('a closed server lets go of connections that a browser opened but never used', async (t) => {
  const { app, host } = await start(t);
  const spare = connect(Number(host.split(':')[1]), '127.0.0.1');
  await new Promise((r) => spare.once('connect', r));
  await fetch(`http://${host}/api/info`); // the server has seen the spare connection by now
  const gone = new Promise((r) => spare.once('close', () => r('gone')));
  spare.on('error', () => {}).resume();
  void app.close();
  // Otherwise the old server lives on after a restart, and answers the next page of that browser with an error.
  const end = await Promise.race([gone, new Promise((r) => setTimeout(() => r('still open'), 2000))]);
  spare.destroy();
  assert.equal(end, 'gone');
});

test('many phones that tap at once do not flood every page with messages', async (t) => {
  const { host } = await start(t);
  const [page, ...phones] = await Promise.all(Array.from({ length: 21 }, () => client(host)));
  let seen = 0;
  page.ws.addEventListener('message', (e) => { if (JSON.parse(e.data).type === 'state') seen++; });
  const from = Date.now();
  for (let i = 0; i < 40; i++) { for (const p of phones) p.send(score(1)); await new Promise((r) => setTimeout(r, 10)); }
  await page.until((m) => m.state?.boards.riftbound.scores[0] === 800);
  assert.ok(seen <= (Date.now() - from) / 50 + 2, `${seen} messages in ${Date.now() - from} ms`);
  [page, ...phones].forEach((c) => c.close());
});

test('a request to nowhere is answered before its body is read', async (t) => {
  const { host } = await start(t);
  const socket = connect(Number(host.split(':')[1]), '127.0.0.1');
  t.after(() => socket.destroy());
  socket.on('error', () => {});
  const answer = new Promise<string>((r) => { socket.once('data', (d) => r(d.toString())); setTimeout(() => r('no answer'), 2000).unref(); });
  socket.write(`POST /nope HTTP/1.1\r\nHost: ${host}\r\nContent-Type: application/json\r\nContent-Length: 1000000\r\n\r\n"unfinished`);
  assert.match(await answer, /^HTTP\/1\.1 404 /);
});

test('searches: a phone may do many, not endlessly, and another website may do none', async (t) => {
  const { app } = await start(t);
  const search = async (remoteAddress: string, headers = {}) => (await app.inject({ url: '/api/cards/fab?q=a', remoteAddress, headers: { host: 'localhost', ...headers } })).statusCode;
  const codes: number[] = [];
  for (let i = 0; i < 60; i++) codes.push(await search('192.168.1.50'));
  const passed = codes.filter((c) => c === 200).length;
  assert.ok(passed >= 20 && passed < 50, `${passed} of 60 passed`);
  assert.deepEqual([codes.at(-1), await search('192.168.1.51'), await search('127.0.0.1')], [429, 200, 200]);
  assert.deepEqual([await search('127.0.0.1', { 'sec-fetch-site': 'cross-site' }), await search('127.0.0.1', { 'sec-fetch-site': 'same-origin' })], [403, 200]);
});

test('an operator message with a strange card id does not stop the server', async (t) => {
  const { host } = await start(t);
  const op = await client(host);
  op.send({ type: 'auth', pin: PIN });
  await op.until((m) => m.type === 'auth');
  for (const id of [{ toString: 1 }, null, 5, ['x']]) for (const type of ['spotlight', 'setCard']) op.send({ type: 'action', action: { type, slot: 'characters', seat: 0, index: 0, card: { id, name: 'x', kind: 'card', image: null } } });
  op.send(score(1));
  await op.until((m) => m.state?.boards.riftbound.scores[0] === 1);
  op.close();
});

test('versions of Node.js with a known hole are refused or named', () => {
  const answer = (v: string) => { const p = nodeProblem(v); return p ? (p.stop ? 'stop' : 'warn') : 'ok'; };
  for (const [versions, want] of [
    [['22.24.0', '22.25.1', '24.24.0', '26.15.1', '26.16.0', '27.0.0', '28.1.0'], 'ok'],
    [['22.18.0', '22.23.5', '23.11.1', '24.23.0', '25.9.0'], 'warn'],
    [['26.0.0', '26.9.9', '26.12.1', '26.15.0'], 'stop'],
  ] as const) for (const v of versions) assert.equal(answer(v), want, v);
});
