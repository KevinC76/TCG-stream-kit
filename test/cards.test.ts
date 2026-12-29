import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createApp } from '../server/app.ts';
import { CATALOGS, Cards, IMPORT_VERSION, isWhole, sniff } from '../server/cards.ts';

const box = (type: string, body = Buffer.alloc(0)) => { const head = Buffer.alloc(8); head.writeUInt32BE(body.length + 8); head.write(type, 4, 'latin1'); return Buffer.concat([head, body]); };
const ftyp = box('ftyp', Buffer.from('avif\0\0\0\0avifmif1miaf', 'latin1'));
const AVIF = Buffer.concat([ftyp, box('meta', Buffer.alloc(40)), box('mdat', Buffer.alloc(200, 7))]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(50), Buffer.from([0xff, 0xd9])]);
const temp = (t: TestContext) => { const dir = mkdtempSync(join(tmpdir(), 'overlay-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; };

/** An app with a few cards, and a pretend internet that counts its requests. */
async function withCards(t: TestContext, game: string, sources: string[], answer: (url: string) => Response | Promise<Response>) {
  const dir = temp(t);
  mkdirSync(join(dir, 'cards'));
  writeFileSync(join(dir, 'cards', `${game}.json`), JSON.stringify(sources.map((source, i) => ({ id: String(i), name: `Card ${i}`, kind: 'card', detail: '', source, colors: [] }))));
  const real = globalThis.fetch;
  const asked: { url: string; at: number }[] = [];
  globalThis.fetch = (async (url: string | URL) => { asked.push({ url: String(url), at: Date.now() }); return answer(String(url)); }) as typeof fetch;
  const { app } = await createApp({ dataDir: dir, pin: '123456', port: 0 });
  t.after(async () => { globalThis.fetch = real; await app.close(); });
  /** Follows redirects inside the app, as a browser does. */
  const get = async (url: string) => {
    const first = await app.inject(url);
    return first.statusCode === 302 && first.headers.location!.startsWith('/') ? app.inject(first.headers.location!) : first;
  };
  return { app, dir, asked, get };
}

test('AVIF: a whole file passes, a cut-off or unclear one does not', () => {
  assert.equal(sniff(AVIF), 'avif');
  assert.equal(isWhole(AVIF), true);
  for (let end = 0; end < AVIF.length; end++) assert.equal(isWhole(AVIF.subarray(0, end)), false, `cut at ${end}`);
  const endless = Buffer.from(AVIF);
  endless.writeUInt32BE(0, ftyp.length + 48); // mdat "until the end of the file"
  assert.equal(isWhole(endless), false);
  assert.equal(isWhole(Buffer.concat([ftyp, box('mdat', Buffer.alloc(9))])), false);
  assert.equal(sniff(box('ftyp', Buffer.from('isom\0\0\0\0isomavc1', 'latin1'))), null);
});

test('AVIF from the card source is served with its own type; as an upload it is refused', async (t) => {
  const source = 'https://cards.lorcast.io/card/digital/large/crd_1.avif?1';
  const { app, get, dir } = await withCards(t, 'lorcana', [source, source.replace('crd_1', 'cut')], (url) => new Response(new Uint8Array(url.includes('cut') ? AVIF.subarray(0, -1) : AVIF)));
  const full = await get('/img/card/lorcana/0');
  assert.deepEqual([full.statusCode, full.headers['content-type'], full.rawPayload.equals(AVIF)], [200, 'image/avif', true]);
  assert.equal((await get('/img/card/lorcana/1')).statusCode, 404);
  assert.equal((await app.inject('/img/card/lorcana/1?s=1')).headers.location, 'https://cards.lorcast.io/card/digital/small/cut.avif?1');
  const upload = (kind: string) => {
    const part = (name: string, value: string) => `--x\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
    const payload = Buffer.concat([Buffer.from(`${part('game', 'lorcana')}${part('kind', kind)}${part('name', 'Mine')}--x\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n`), AVIF, Buffer.from('\r\n--x--\r\n')]);
    return app.inject({ method: 'POST', url: '/api/upload', headers: { 'x-pin': '123456', 'content-type': 'multipart/form-data; boundary=x' }, payload });
  };
  for (const kind of ['card', 'back']) { const res = await upload(kind); assert.equal(res.statusCode, 400); assert.match(res.body, /PNG, JPG or WebP/); }
  assert.deepEqual(readdirSync(join(dir, 'uploads')), []);
});

const ygo = (n: number) => Array.from({ length: n }, (_, i) => `https://images.ygoprodeck.com/images/cards/${i}.jpg`);

test('Yu-Gi-Oh! gallery: no browser goes to YGOPRODeck, each image is downloaded once, and requests are spread out', async (t) => {
  const { app, asked, get } = await withCards(t, 'yugioh', ygo(12), async () => { await new Promise((r) => setTimeout(r, 20)); return new Response(new Uint8Array(JPG)); });
  const page = () => Promise.all(Array.from({ length: 12 }, async (_, i) => {
    const first = await app.inject(`/img/card/yugioh/${i}?s=1`);
    assert.doesNotMatch(String(first.headers.location ?? ''), /^(https?:)?\/\//);
    const res = await get(`/img/card/yugioh/${i}?s=1`);
    assert.deepEqual([res.statusCode, res.headers['content-type']], [200, 'image/jpeg']);
  }));
  await Promise.all([page(), page()]); // two screens at once
  assert.deepEqual(asked.map((a) => a.url).sort(), ygo(12).map((u) => u.replace('/cards/', '/cards_small/')).sort());
  // Timers can be a little early, so the total is checked: 12 requests take at least 11 gaps.
  assert.ok(asked.at(-1)!.at - asked[0].at >= 1000, 'requests came too fast');
  await page();
  assert.equal(asked.length, 12);
  assert.equal((await get('/img/card/yugioh/0')).statusCode, 200);
  assert.equal(asked.at(-1)!.url, ygo(1)[0]);
});

test('Yu-Gi-Oh! gallery: when the source refuses, it is left alone for a while', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const { asked, get } = await withCards(t, 'yugioh', ygo(5), () => new Response('blocked', { status: 429 }));
  for (let i = 0; i < 5; i++) assert.equal((await get(`/img/card/yugioh/${i}?s=1`)).statusCode, 404);
  assert.equal(asked.length, 1);
});

test('import: Lorcast and YGOPRODeck lists become cards, and only the named games are imported', async (t) => {
  const dir = temp(t);
  mkdirSync(join(dir, 'cards'));
  writeFileSync(join(dir, 'cards', 'versions.json'), JSON.stringify({ fab: IMPORT_VERSION }));
  const print = (name: string, version: string | null, rarity: string, number: string, more = {}) => ({ name, version, rarity, collector_number: number, type: ['Character'], ink: 'Amber', inks: null, illustrators: ['A', 'B'], image_uris: { digital: { large: `https://cards.lorcast.io/card/digital/large/${number}.avif` } }, ...more });
  const image = (id: number) => [{ image_url: `https://images.ygoprodeck.com/images/cards/${id}.jpg` }];
  const pages = {
    'https://api.lorcast.com/v0/sets': { results: [{ code: 'P1', name: 'Promo Set 1' }, { code: '1', name: 'The First Chapter' }] },
    'https://api.lorcast.com/v0/sets/P1/cards': [print('Ariel', 'On Human Legs', 'Promo', '9'), print('Ariel', '"On Human Legs"', 'Promo', '10')],
    'https://api.lorcast.com/v0/sets/1/cards': [
      print('Ariel', 'On Human Legs', 'Uncommon', '1'), print('Ariel', 'On Human Legs', 'Enchanted', '205'),
      print('You’re Welcome', null, 'Rare', '3', { type: ['Action', 'Song'], ink: null, inks: ['Amethyst', 'Steel'] }),
    ],
    'https://db.ygoprodeck.com/api/v7/cardinfo.php': { data: [
      { id: 46986414, name: 'Dark Magician', type: 'Normal Monster', humanReadableCardType: 'Normal Monster', race: 'Spellcaster', attribute: 'DARK', card_images: image(46986414) },
      { id: 483, name: 'Parallel Teleport', type: 'Spell Card', humanReadableCardType: 'Quick-Play Spell', race: 'Quick-Play', card_images: image(483) },
      { id: 3, name: 'Mirror Force', type: 'Trap Card', humanReadableCardType: 'Normal Trap', race: 'Normal', card_images: image(3) },
      { id: 4, name: 'Ilios', type: 'Effect Monster', humanReadableCardType: 'Effect Monster', race: 'Dragon', attribute: null, card_images: image(4) },
      { id: 5, name: 'Sheep Token', type: 'Token', race: 'Beast', attribute: 'EARTH', card_images: image(5) },
      { id: 6, name: 'Destiny Draw', type: 'Skill Card', race: 'Yami Yugi', card_images: image(6) },
      { id: 7, name: '???', type: 'Spell Card', race: 'Normal', card_images: image(7) },
    ] },
  };
  const mock = `const pages = ${JSON.stringify(pages)}; globalThis.fetch = async (url) => pages[url] ? new Response(JSON.stringify(pages[url])) : new Response('', { status: 404 });`;
  await promisify(execFile)(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(mock)}`, join(import.meta.dirname, '..', 'scripts', 'import-cards.ts'), 'lorcana', 'yugioh'], { env: { ...process.env, OVERLAY_DATA: dir } });
  const read = (file: string) => JSON.parse(readFileSync(join(dir, 'cards', file), 'utf8'));
  const short = (file: string) => read(file).map((c: any) => [c.name, c.detail, c.colors.join('+'), c.source.split('/').at(-1)]);
  assert.deepEqual(short('lorcana.json'), [
    ['Ariel - On Human Legs', 'Character · The First Chapter · 1', 'amber', '1.avif'],
    ['Ariel - "On Human Legs"', 'Character · Promo Set 1 · 10', 'amber', '10.avif'],
    ['You’re Welcome', 'Action Song · The First Chapter · 3', 'amethyst+steel', '3.avif'],
  ]);
  assert.deepEqual(short('yugioh.json'), [
    ['Dark Magician', 'Normal Monster · Spellcaster · 46986414', 'dark', '46986414.jpg'],
    ['Parallel Teleport', 'Quick-Play Spell · Quick-Play · 00000483', 'spell', '483.jpg'],
    ['Mirror Force', 'Normal Trap · Normal · 00000003', 'trap', '3.jpg'],
    ['Ilios', 'Effect Monster · Dragon · 00000004', '', '4.jpg'],
  ]);
  assert.equal(existsSync(join(dir, 'cards', 'riftbound.json')), false);
  // An existing install keeps its games: the launcher only sees the new ones as missing.
  const stale = (versions: Record<string, string>) => CATALOGS.filter((g) => versions[g] !== IMPORT_VERSION);
  assert.deepEqual(stale(Object.fromEntries(['riftbound', 'fab', 'duel-masters', 'pokemon', 'one-piece', 'gundam', 'hero-rush'].map((g) => [g, '4']))), ['lorcana', 'yugioh']);
  assert.deepEqual(read('versions.json'), { fab: IMPORT_VERSION, lorcana: IMPORT_VERSION, yugioh: IMPORT_VERSION });
});

test('a flood of gallery pictures cannot hold up the card that the operator shows', async (t) => {
  const { dir, asked } = await withCards(t, 'yugioh', ygo(400), () => new Response(new Uint8Array(JPG)));
  const cards = new Cards(dir);
  t.after(() => cards.stop());
  const small = Array.from({ length: 300 }, (_, i) => cards.image('yugioh', String(i), true));
  const full = Array.from({ length: 50 }, (_, i) => cards.image('yugioh', String(i + 300)));
  cards.want('yugioh', '399');
  assert.ok(await cards.image('yugioh', '399'));
  // One other may already have started, and more may follow while this one is written to the disk.
  const place = asked.findIndex((a) => a.url.endsWith('/cards/399.jpg'));
  assert.ok(place === 0 || place === 1, `it was number ${place + 1}`);
  // Above the limit the oldest are given up at once, instead of filling the disk for minutes.
  assert.deepEqual(await Promise.all(small.slice(0, 180)), Array(180).fill(null));
  cards.stop();
  await Promise.all([...small, ...full]);
});

test('downloads: six at a time, and the card that the operator shows goes first', async (t) => {
  // Every download waits until the test lets it go, so the speed of the computer does not matter.
  const held: (() => void)[] = [];
  const { dir, asked } = await withCards(t, 'pokemon', Array.from({ length: 60 }, (_, i) => `https://images.pokemontcg.io/set/${i}.png`), async () => {
    await new Promise<void>((go) => held.push(go));
    return new Response(new Uint8Array(JPG));
  });
  const until = async (n: number) => { while (asked.length < n) await new Promise((r) => setTimeout(r, 1)); await new Promise((r) => setTimeout(r, 5)); assert.equal(asked.length, n); };
  const cards = new Cards(dir);
  const all = Array.from({ length: 60 }, (_, i) => cards.image('pokemon', String(i)));
  cards.want('pokemon', '59');
  await until(6);
  for (let n = 7; n <= 60; n++) { held.shift()!(); await until(n); if (n === 7) assert.match(asked[6].url, /\/59\.png$/); }
  held.forEach((go) => go());
  assert.ok((await Promise.all(all)).every(Boolean));
});

test('One Piece pictures come from this server, because their site refuses other pages', async (t) => {
  const { app, get } = await withCards(t, 'one-piece', ['https://en.onepiece-cardgame.com/images/cardlist/card/OP01-001.png?1'], () => new Response(new Uint8Array(JPG)));
  const first = await app.inject('/img/card/one-piece/0?s=1');
  assert.match(first.headers.location!, /^\/img\/card\/one-piece\//);
  const picture = await get('/img/card/one-piece/0?s=1');
  assert.deepEqual([picture.statusCode, picture.headers['content-type']], [200, 'image/jpeg']);
});

test('a card list cannot send the browser or the server to another address', async (t) => {
  const bad = ['http://images.ygoprodeck.com/a.jpg', 'https://192.168.1.1/reboot', 'https://evil.example/a.jpg', 'https://storage.googleapis.com/other/a.png', 'https://cards.lorcast.io.evil.example/a.jpg'];
  const { app, asked } = await withCards(t, 'fab', [...bad, 'https://storage.googleapis.com/fabmaster/a.png'], () => new Response(new Uint8Array(JPG)));
  for (const i of bad.keys()) for (const size of ['', '?s=1']) assert.equal((await app.inject(`/img/card/fab/${i}${size}`)).statusCode, 404, bad[i] + size);
  assert.deepEqual(asked, []);
  assert.equal((await app.inject(`/img/card/fab/${bad.length}`)).statusCode, 200);
});
