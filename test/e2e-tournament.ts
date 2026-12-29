/** Browser test of the tournament: the metagame and top cut on stream, and the operator views that fill them. */
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { bracketRounds, bracketSize, type Entrant } from '../shared/bracket.ts';
import { GAME_IDS, type Action, type MatchState } from '../shared/game.ts';
import type { DeckRow } from '../shared/metagame.ts';
import type { ObsStatus } from '../shared/scenes.ts';
import { PIN, startKit, step } from './e2e-kit.ts';

/** One part of the test with its own server, so the parts can run side by side. */
async function start(offset: number) {
  const kit = await startKit(offset);
  const { base, shots, errors, open } = kit;

  /** A second operator without a screen, so setting up a scene costs no clicks. */
  const socket = new WebSocket(`${base.replace('http', 'ws')}/ws`);
  let state!: MatchState;
  socket.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === 'state') state = m.state; };
  await new Promise((r) => { socket.onopen = r; });
  socket.send(JSON.stringify({ type: 'auth', pin: PIN }));
  const act = (...actions: Action[]) => { for (const action of actions) socket.send(JSON.stringify({ type: 'action', action })); };
  const until = async (what: string, ok: () => boolean) => { for (let i = 0; i < 80; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 50)); } assert.fail(`never happened: ${what}`); };

  let obs: ObsStatus = { seq: 0, connected: true, problem: null, scene: 'match', cameras: [], chosen: { table: null, caster1: null, caster2: null, player1: null, player2: null }, unsent: [], needsBrowserSource: false, busy: false };
  /** Every request body the server would get, to check that no name of a player is in it. */
  const sent: string[] = [];
  let lookup = true;
  const standIn = async (p: Page) => {
    await p.routeWebSocket(/\/ws\?/, (ws) => {
      const server = ws.connectToServer();
      ws.onMessage((data) => { sent.push(String(data)); server.send(data); });
      // The real server says that OBS is off, which would overwrite the stand-in.
      server.onMessage((data) => { if (JSON.parse(String(data)).type !== 'obs') ws.send(data); });
    });
    await p.route('**/api/obs**', async (route) => {
      const body = route.request().postDataJSON();
      if (body?.scene) obs = { ...obs, scene: body.scene };
      return route.fulfill({ json: obs });
    });
    await p.route('**/api/decks', async (route) => {
      const { names } = route.request().postDataJSON() as { names: string[] };
      sent.push(route.request().postData()!);
      if (!lookup) return route.fulfill({ status: 500, json: {} });
      return route.fulfill({ json: Object.fromEntries(names.map((n) => [n, n === 'Glass Archer' ? null : { name: n, image: null }])) });
    });
  };
  return {
    act, until, standIn, sent, open, shots,
    get state() { return state; }, get obs() { return obs; },
    set lookup(on: boolean) { lookup = on; },
    async close() { socket.close(); await kit.close(); assert.deepEqual(errors, []); },
  };
}
type Kit = Awaited<ReturnType<typeof start>>;

const PEOPLE = ['Nadia Quill', 'Tomas Verrin', 'Ines Halvorsen', 'Obi Marlowe', 'Lena Osei', 'Rafe Lindqvist', 'Priya Castellan', 'Jonas Wick', 'Odette Fairweather', 'Kofi Brandt', 'Maximiliana Featherstone-Okonkwo', 'Sunniva Dahl', 'Bartholomew van der Westhuizen-Smythe', 'Teo Marchetti', 'Wren Abara', 'Yusuf Delacroix'];
const DECKS = ['Tide Warden', 'Ember Scholar', 'Pale Duelist', 'Root Speaker', 'Storm-Touched Oracle', 'Iron Matron', 'Glass Archer', 'The Hollow Regent, Keeper of the Last Gate'];
const entrants = (n: number): Entrant[] => Array.from({ length: n }, (_, i) => ({ name: PEOPLE[i] ?? `Player number ${i + 1}`, deck: DECKS[i % DECKS.length] }));
const decks = (n: number): DeckRow[] => Array.from({ length: n }, (_, i) => ({ name: DECKS[i] ?? `Deck number ${i + 1}`, count: Math.max(1, 14 - i), image: null, colors: [] }));

const signIn = async (p: Page) => { await p.getByLabel('PIN').fill(PIN); await p.getByRole('button', { name: 'Sign in' }).click(); await p.locator('.control').waitFor(); };
const view = (p: Page, name: string) => p.getByRole('navigation', { name: 'Views' }).getByRole('button', { name }).click();
const press = (p: Page, name: string | RegExp) => p.getByRole('button', { name, exact: typeof name === 'string' }).click();
const shot = async (k: Kit, p: Page, name: string) => { await p.waitForTimeout(100); await p.evaluate(() => document.getAnimations().forEach((a) => a.finish())); await p.screenshot({ path: join(k.shots, name) }); };

/** Text that is too small, cut off or outside the picture. */
const problems = (p: Page) => p.evaluate(() => {
  const out: string[] = [];
  const box = document.querySelector('.sheet')!.getBoundingClientRect();
  for (const el of document.querySelectorAll<HTMLElement>('.sheet :is(h1, h2, p, strong, small, b, .name > span, .tag, .part, .br-box, .br-champ, li)')) {
    const r = el.getBoundingClientRect();
    const text = el.textContent!.slice(0, 40);
    if (!r.width || !text) continue;
    if (!el.matches('li, .br-box, .br-champ') && parseFloat(getComputedStyle(el).fontSize) < 20) out.push(`small: ${text}`);
    if (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1) out.push(`outside: ${text}`);
    if (el.matches('strong, small, .name > span') && !el.matches('.br-champ small') && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + (el.closest('.mg') ? 0 : 9))) out.push(`cut off: ${text}`);
  }
  const boxes = [...document.querySelectorAll('.br-box, .br-champ, .mg li')].map((e) => ({ r: e.getBoundingClientRect(), t: e.textContent!.slice(0, 20) }));
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => { if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1) out.push(`${a.t} covers ${b.t}`); }));
  return out;
});
/** Buttons and lists a thumb can hit, and no sideways scrolling. */
const thumbs = (p: Page) => p.evaluate(() => {
  const out: string[] = document.documentElement.scrollWidth > innerWidth ? [`page is ${document.documentElement.scrollWidth}px wide`] : [];
  for (const e of document.querySelectorAll('.control :is(button, select, .btn, .samples a, textarea, summary), .control input:not([type=file], [type=checkbox])')) {
    const r = e.getBoundingClientRect();
    if (r.width && !e.closest('footer') && (r.width < 43.9 || r.height < 43.9)) out.push(`${e.textContent!.slice(0, 30) || e.tagName} is ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  return out;
});

/** A small real .xlsx: a ZIP without compression, one text cell at a time. */
function xlsx(sheets: Record<string, string[][]>): Buffer {
  const names = Object.keys(sheets);
  const head = '<?xml version="1.0" encoding="UTF-8"?>';
  const cell = (v: string, x: number, y: number) => `<c r="${String.fromCharCode(65 + x)}${y + 1}" t="inlineStr"><is><t>${v}</t></is></c>`;
  const files: Record<string, string> = {
    '[Content_Types].xml': `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`,
    ...Object.fromEntries(names.map((n, i) => [`xl/worksheets/sheet${i + 1}.xml`, `${head}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheets[n].map((r, y) => `<row r="${y + 1}">${r.map((v, x) => cell(v, x, y)).join('')}</row>`).join('')}</sheetData></worksheet>`])),
  };
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const same = Buffer.alloc(26);
    same.writeUInt16LE(20, 0); same.writeUInt32LE(crc32(data), 10); same.writeUInt32LE(data.length, 14); same.writeUInt32LE(data.length, 18); same.writeUInt16LE(name.length, 22);
    local.push(Buffer.from('PK\x03\x04'), same, Buffer.from(name), data);
    const rest = Buffer.alloc(14);
    rest.writeUInt32LE(at, 10);
    central.push(Buffer.from('PK\x01\x02\x14\x00'), same, rest, Buffer.from(name));
    at += 30 + name.length + data.length;
  }
  const list = Buffer.concat(central);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(Object.keys(files).length, 4); end.writeUInt16LE(Object.keys(files).length, 6); end.writeUInt32LE(list.length, 8); end.writeUInt32LE(at, 12);
  return Buffer.concat([...local, list, Buffer.from('PK\x05\x06'), end]);
}
const csv = (name: string, rows: string[][]) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c)).join(',')).join('\n')) });

const rows = [['Player', 'Legend', 'Record'], ...Array.from({ length: 40 }, (_, i) => [`Secret Person ${i + 1}`, i < 2 ? 'Tide Wardn' : i === 5 ? '' : DECKS[i % 8], '3-1'])];

async function onStream(k: Kit) {
  const [chart, cut] = await Promise.all([k.open('/metagame', 1920, 1080), k.open('/bracket', 1920, 1080)]);

  await chart.locator('.bg').waitFor();
  assert.deepEqual([await chart.locator('.sheet').count(), await cut.locator('.sheet').count()], [0, 0]);
  step('without a list both pages show only the background');

  k.act({ type: 'setText', field: 'eventName', value: 'Friday Night Cards' });
  for (const n of [1, 5, 11, 12, 30]) {
    k.act({ type: 'metagame', game: 'riftbound', rows: decks(n) });
    await chart.locator('.mg li').nth(Math.min(n, 11) - 1).waitFor();
    await chart.waitForFunction((rows) => document.querySelectorAll('.mg li').length === rows, Math.min(n, 11));
    assert.equal(await chart.locator('.mg .other').count(), n > 11 ? 1 : 0);
    await shot(k, chart, `metagame-${n}.png`);
    assert.deepEqual(await problems(chart), [], `${n} decks`);
  }
  assert.match(await chart.locator('.sheet header').innerText(), /Friday Night Cards · 1v1 Match · \d+ players/);
  assert.equal(await chart.locator('.mg li').last().locator('.name').innerText(), 'Other');
  // The bars are in proportion, from zero.
  const bars = await chart.locator('.mg li').evaluateAll((l) => l.map((e) => (e.querySelector('.fill') as HTMLElement).offsetWidth));
  assert.ok(Math.abs(bars[1] / bars[0] - 13 / 14) < 0.01);
  step('metagame: 1 to 30 decks fit, small decks become Other, and the bars are in proportion');

  for (const game of GAME_IDS) {
    k.act({ type: 'setGame', game });
    const rows = decks(12).map((r, i) => (game === 'lorcana' ? { ...r, name: ['Amber / Amethyst', 'Emerald / Sapphire', 'Ruby / Steel', 'Amber'][i] ?? `Pair ${i}`, colors: [['amber', 'amethyst'], ['emerald', 'sapphire'], ['ruby', 'steel'], ['amber']][i] ?? ['ruby', 'steel'] } : r));
    k.act({ type: 'metagame', game, rows }, { type: 'bracketStart', entrants: entrants(8) }, { type: 'background', scene: 'all', background: { kind: 'theme' } });
    await Promise.all([chart, cut].map((p) => p.locator(`.ov[data-game=${game}] .bg[data-theme=${game}]`).waitFor()));
    await chart.locator('.mg').waitFor();
    if (game === 'lorcana') assert.deepEqual([await chart.locator('.inks').first().locator('i').count(), await chart.locator('.mg li').nth(3).locator('.inks i').count()], [2, 1]);
    await Promise.all([shot(k, chart, `metagame-${game}.png`), shot(k, cut, `bracket-${game}.png`)]);
    assert.deepEqual([...await problems(chart), ...await problems(cut)], [], game);
  }
  k.act({ type: 'setGame', game: 'riftbound' });
  // The name of the game only appears once the page knows that the table plays another one.
  await chart.locator('.ov[data-game=yugioh] .sheet header p', { hasText: 'Yu-Gi-Oh!' }).waitFor();
  step('all ten games: own colours and background, ink pairs for Lorcana, and a list keeps its game when the table changes');

  k.act({ type: 'background', scene: 'metagame', background: { kind: 'solid', color: '#1b3a4b' } }, { type: 'background', scene: 'bracket', background: { kind: 'transparent' } });
  await cut.locator('.bg').waitFor({ state: 'detached' });
  await chart.locator('.bg:not([data-theme])').waitFor();
  assert.equal(await chart.locator('.bg').evaluate((e) => getComputedStyle(e).backgroundColor), 'rgb(27, 58, 75)');
  k.act({ type: 'background', scene: 'metagame', background: null }, { type: 'background', scene: 'bracket', background: null });
  await cut.locator('.bg').waitFor();
  step('both scenes follow the background setting, or their own');

  const best = async (upset = false) => {
    for (let round = 0; round < k.state.bracket!.winners.length; round++) {
      const list = bracketRounds(k.state.bracket!)[round];
      list.forEach((x, match) => { if (!x.bye) k.act({ type: 'bracketWin', round, match, side: (x.seeds[0]! < x.seeds[1]!) !== upset ? 0 : 1 }); });
      await k.until(`round ${round}`, () => bracketRounds(k.state.bracket!)[round].every((x) => x.winner));
    }
  };
  for (const n of [2, 3, 4, 6, 8, 12, 16, 24, 32]) {
    // From 12 players on the last seed wins, with a long name and deck.
    k.act({ type: 'bracketStart', entrants: entrants(n).map((e, i) => (n >= 12 && i === n - 1 ? { name: PEOPLE[12], deck: DECKS[7] } : e)) });
    await cut.getByRole('heading', { name: `Top ${n}`, exact: true }).waitFor();
    await shot(k, cut, `bracket-${n}-new.png`);
    assert.deepEqual(await problems(cut), [], `top ${n}`);
    const byes = bracketSize(n) - n;
    if (n <= 16) assert.equal(await cut.locator('.br-box.bye').count(), byes);
    await k.until(`top ${n}`, () => k.state.bracket?.entrants.length === n);
    await best(n >= 12);
    await cut.locator('.br-champ').waitFor();
    if (n > 16) k.act({ type: 'bracketHalf', half: 'bottom' });
    if (n > 16) await cut.getByText('Bottom half').waitFor();
    await shot(k, cut, `bracket-${n}-won.png`);
    assert.deepEqual(await problems(cut), [], `top ${n} with a winner`);
  }
  step('top cut: 2 to 32 players fit, with long names, byes and a winner');

  // The clock of the page is moved instead of waiting for it.
  const turns = await k.open('/bracket', 1920, 1080, false, (p) => p.clock.install());
  k.act({ type: 'bracketHalf', half: 'auto' });
  await turns.getByText('Top half').waitFor();
  await turns.clock.runFor(15_000);
  assert.ok(await turns.getByText('Top half').isVisible());
  await turns.clock.runFor(6_000);
  await turns.getByText('Bottom half').waitFor();
  await turns.clock.runFor(20_000);
  await turns.getByText('Top half').waitFor();
  k.act({ type: 'bracketHalf', half: 'bottom' });
  await turns.getByText('Bottom half').waitFor();
  await turns.close();
  step('above 16 players the halves take turns every 20 seconds, or stay where the operator puts them');

  // Only transform and opacity may move: the laptop also runs OBS.
  for (const p of [chart, cut]) {
    await p.reload();
    await p.locator('.sheet').waitFor();
    const moving = await p.evaluate(() => [...new Set(document.getAnimations().flatMap((a) => (a.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k))))]);
    assert.deepEqual(moving.filter((k) => !['offset', 'computedOffset', 'easing', 'composite', 'transform', 'opacity'].includes(k)), []);
    for (const [name, width, height] of [['844', 844, 390], ['390', 390, 844]] as const) {
      await p.setViewportSize({ width, height });
      await p.waitForTimeout(100);
      const r = (await p.locator('.sheet').boundingBox())!;
      assert.ok(r.x >= 0 && r.x + r.width <= width && r.y >= 0 && r.y + r.height <= height && r.width > r.height, JSON.stringify(r));
      await shot(k, p, `${p === chart ? 'metagame' : 'bracket'}-phone-${name}.png`);
    }
    await p.setViewportSize({ width: 1920, height: 1080 });
  }
  step('only transform and opacity move, and a phone shows the whole picture');
}

async function metagameView(k: Kit) {
  const op = await k.open('/control', 1280, 900, false, k.standIn);
  await signIn(op);
  await view(op, 'Metagame');
  await op.reload();
  await op.getByRole('heading', { name: 'Upload the list of decks' }).waitFor();
  assert.equal(await op.locator('.samples a').count(), 4);
  assert.match((await op.locator('.samples a').first().getAttribute('href'))!, /^\/samples\/riftbound-players\.xlsx$/);
  await shot(k, op, 'control-metagame-1.png');

  const file = op.locator('input[type=file][accept*=".xlsx"]').first();
  await file.setInputFiles({ name: 'empty.csv', mimeType: 'text/csv', buffer: Buffer.from('') });
  const problem = op.getByRole('alert').filter({ hasText: 'empty.csv' });
  await problem.waitFor();
  await shot(k, op, 'control-metagame-1-error.png');
  step('a list that cannot be read says which file and why, and a new one can be chosen right away');

  await file.setInputFiles({ name: 'decks-friday.xlsx', mimeType: 'application/octet-stream', buffer: xlsx({ Notes: [['Bring snacks'], ['Thanks']], Decks: rows }) });
  await op.getByRole('combobox', { name: 'Sheet', exact: true }).selectOption({ label: 'Decks (41 rows)' });
  await op.getByRole('heading', { name: 'decks-friday.xlsx, 40 rows' }).waitFor();
  const deckColumn = op.getByLabel('Column with the Legend');
  assert.equal(await deckColumn.inputValue(), '1');
  assert.deepEqual(await op.locator('.scroll th.use').allInnerTexts(), ['Legend']);
  await deckColumn.selectOption({ label: 'Record' });
  assert.deepEqual(await op.locator('.scroll th.use').allInnerTexts(), ['Record']);
  await deckColumn.selectOption({ label: 'Legend' });
  await shot(k, op, 'control-metagame-2.png');
  await press(op, 'Continue');
  await op.getByRole('heading', { name: 'Are these the same deck?' }).waitFor();
  assert.equal(k.state.metagame, null);
  await op.getByRole('heading', { name: /^39 players, 9 Legends$/ }).waitFor();
  await op.getByText('1 line was skipped').click();
  await op.getByText(/^Line 7: /).waitFor();
  await op.getByText('No picture for: Glass Archer.').waitFor();
  await shot(k, op, 'control-metagame-3.png');
  await press(op, 'Merge Tide Wardn into Tide Warden');
  await op.getByRole('heading', { name: '39 players, 8 Legends' }).waitFor();
  assert.ok(!await op.getByText('Are these the same deck?').isVisible());

  await view(op, 'Match');
  await view(op, 'Metagame');
  await op.getByRole('heading', { name: '39 players, 8 Legends' }).waitFor();
  await press(op, 'Show on stream');
  await op.getByText('On stream now.').waitFor();
  await k.until('the metagame', () => k.state.metagame?.total === 39 && k.state.metagame.rows.length === 8);
  assert.equal(k.obs.scene, 'metagame');
  await op.frameLocator('iframe.frame').getByText('39 players').waitFor();
  await shot(k, op, 'control-metagame-4.png');
  assert.ok(!k.sent.some((body) => body.includes('Secret Person')), 'names of players stay in the browser');
  await press(op, 'Back to the match');
  await op.getByText('Ready for the stream.').waitFor();
  assert.equal(k.obs.scene, 'match');
  step('Excel file: pick the sheet, change the column, see skipped lines, merge, and show it; no player name leaves the browser');

  await press(op, 'New list');
  await op.getByLabel('Or paste from a spreadsheet').fill('Legend\tPlayers\nTide Warden\t9\nEmber Scholar\t4');
  k.lookup = false;
  await press(op, 'Use the pasted list');
  await press(op, 'Continue');
  await op.getByRole('heading', { name: '13 players, 2 Legends' }).waitFor();
  await op.getByText('The pictures could not be looked up').waitFor();
  await press(op, 'Save for later');
  await k.until('the pasted list', () => k.state.metagame?.total === 13);
  assert.equal(k.obs.scene, 'match');
  // Somebody else removed the list. A new file must not bring the old one back.
  k.act({ type: 'metagameClear' });
  await op.getByRole('heading', { name: 'Upload the list of decks' }).waitFor();
  await file.setInputFiles(csv('new.csv', [['Legend', 'Count'], ['Pale Duelist', '7']]));
  await press(op, 'Continue');
  await op.getByRole('heading', { name: '7 players, 1 Legend' }).waitFor();
  await press(op, 'Save for later');
  await k.until('the new list', () => k.state.metagame?.total === 7);
  await press(op, 'Clear');
  await k.until('no metagame', () => k.state.metagame === null);
  await op.getByRole('heading', { name: 'Upload the list of decks' }).waitFor();
  k.lookup = true;
  step('pasted list with a count per deck, saved for later, still works without pictures, and Clear removes it');

  k.act({ type: 'setGame', game: 'lorcana' });
  await op.locator('.control[data-game=lorcana]').waitFor();
  await file.setInputFiles(csv('inks.csv', [['Ink 1', 'Ink 2', 'Count'], ['Amber', 'Steel', '6'], ['Ruby', 'Sapphire', '3']]));
  await op.getByLabel('Column with the second ink').waitFor();
  await press(op, 'Continue');
  await op.getByRole('heading', { name: '9 players, 2 ink pairs' }).waitFor();
  await press(op, 'Save for later');
  await k.until('the inks', () => k.state.metagame?.rows[0].colors.join() === 'amber,steel');
  k.act({ type: 'setGame', game: 'riftbound' }, { type: 'metagameClear' });
  step('Lorcana takes the inks from two columns');

  const many = [['Player', 'Legend'], ...Array.from({ length: 5000 }, (_, i) => [`Person ${i}`, `Deck ${i}`])];
  await op.locator('.control[data-game=riftbound]').waitFor();
  await op.evaluate(() => { const w = window as unknown as { gap: number }; w.gap = 0; let last = performance.now(); setInterval(() => { const now = performance.now(); w.gap = Math.max(w.gap, now - last); last = now; }, 10); });
  await file.setInputFiles(csv('large.csv', many));
  await op.getByRole('heading', { name: 'large.csv, 5000 rows' }).waitFor({ timeout: 30_000 });
  await press(op, 'Continue');
  await op.getByText('These are 5000 different names, and the limit is 80.').waitFor({ timeout: 60_000 });
  const gap = await op.evaluate(() => (window as unknown as { gap: number }).gap);
  assert.ok(gap < 1500, `the page stood still for ${Math.round(gap)} ms`);
  assert.ok(await op.getByRole('button', { name: 'Show on stream' }).isDisabled());
  await press(op, 'Back');
  step(`a list of 5000 lines does not freeze the page (longest pause ${Math.round(gap)} ms), and too many names cannot go on stream`);
}

async function topCutView(k: Kit) {
  const [op, cut] = await Promise.all([k.open('/control', 1280, 900, false, k.standIn), k.open('/bracket', 1920, 1080)]);
  await signIn(op);
  await view(op, 'Top cut');
  const players = op.getByLabel(/^One player per line/);
  await players.fill('Player\nNadia Quill;Tide Warden\nTomas Verrin');
  await op.locator('.seeds li').nth(1).waitFor();
  assert.deepEqual([await op.locator('.seeds li').count(), (await op.locator('.seeds li').first().innerText()).includes(';')], [2, false]);
  await players.fill(entrants(6).map((e) => `${e.name}, ${e.deck}`).join('\n'));
  await op.getByText('6 of 6 players. The top 2 seeds get a bye.').waitFor();
  assert.equal(await op.locator('.seeds em').count(), 2);
  await press(op, '8');
  await op.getByText('6 of 8 players. Add 2 more').waitFor();
  assert.ok(await op.getByRole('button', { name: 'Make bracket' }).isDisabled());
  await op.getByLabel('Or any number from 2 to 32').fill('33');
  assert.ok(await op.getByRole('button', { name: 'Make bracket' }).isDisabled());
  await op.getByLabel('Or any number from 2 to 32').fill('6');
  await press(op, `Move ${PEOPLE[2]} up, now seed 3`);
  await op.waitForFunction((name) => document.activeElement?.getAttribute('aria-label') === `Move ${name} up, now seed 2`, PEOPLE[2]);
  await op.keyboard.press('Enter');
  assert.match(await players.inputValue(), /^Ines Halvorsen, Pale Duelist\nNadia Quill/);
  await press(op, `Move ${PEOPLE[2]} down, now seed 1`);
  await press(op, `Move ${PEOPLE[2]} down, now seed 2`);
  await view(op, 'Stream');
  await view(op, 'Top cut');
  await op.getByText('6 of 6 players').waitFor();
  await shot(k, op, 'control-topcut-1.png');
  await press(op, 'Make bracket');
  await k.until('the bracket', () => k.state.bracket?.entrants.length === 6);
  assert.deepEqual(k.state.bracket!.entrants, entrants(6));
  step('type the players, see the byes, change the order with the keyboard, and make the bracket');

  const winner = (name: string, round: string) => op.getByRole('region', { name: round, exact: true }).getByRole('button', { name: new RegExp(`${name}$`) });
  const [q1, q4, q5, q6] = [PEOPLE[0], PEOPLE[3], PEOPLE[4], PEOPLE[5]];
  await winner(q4, 'Quarterfinals').click();
  await winner(q6, 'Quarterfinals').click();
  await winner(q4, 'Semifinals').waitFor();
  await winner(q1, 'Semifinals').click();
  await k.until('a finalist', () => k.state.bracket!.winners[1][0] === 0);
  await winner(q5, 'Quarterfinals').click();
  await op.getByText(`${q4} already moved on. One later result is cleared.`).waitFor();
  await press(op, 'Cancel');
  assert.equal(k.state.bracket!.winners[1][0], 0);
  await winner(q5, 'Quarterfinals').click();
  await press(op, 'Change winner');
  await k.until('the change', () => k.state.bracket!.winners[1][0] === null);
  await winner(q5, 'Semifinals').waitFor();
  step('press the winner; a result that already moved on asks first');

  // Bracket names are on the stream page at once.
  const semi = op.getByRole('region', { name: 'Semifinals', exact: true }).locator('.bm').first();
  await semi.getByRole('button', { name: 'Play on the table' }).click();
  await k.until('the names on the table', () => k.state.names[0] === q1 && k.state.names[1] === q5);
  assert.equal(k.state.roundLabel, 'Semifinals');
  await semi.getByText('On the table', { exact: true }).waitFor();
  // Round wins at the starting score are a match as well.
  k.act({ type: 'addWins', field: 'roundWins', side: 0, delta: 1 });
  await k.until('a round win', () => k.state.roundWins[0] === 1);
  const other = op.getByRole('region', { name: 'Semifinals', exact: true }).locator('.bm').nth(1);
  await other.getByRole('button', { name: 'Play on the table' }).click();
  await op.getByText(`${q1} and ${q5} are on the scoreboard.`).waitFor();
  await press(op, 'Cancel');
  assert.equal(k.state.names[0], q1);
  await winner(q4, 'Quarterfinals').click();
  await op.getByText('The scoreboard keeps the old names').waitFor();
  await press(op, 'Cancel');
  await shot(k, op, 'control-topcut-2.png');
  await other.getByRole('button', { name: 'Play on the table' }).click();
  await op.locator('dialog').getByRole('button', { name: 'Play on the table' }).click();
  await k.until('the other match', () => k.state.names[0] === q6 && k.state.roundWins[0] === 0);
  k.act({ type: 'setFormat', format: 'war' });
  await op.getByText('choose a format for two players first').waitFor();
  assert.equal(await op.getByRole('button', { name: /on the table/i }).count(), 0);
  k.act({ type: 'setFormat', format: 'match' });
  step('Play on the table fills in names and round, asks when a match has a score, and is only there for two players');

  await press(op, 'Edit players');
  await op.getByLabel('Player 1', { exact: true }).fill('Nadia Quill-Smith');
  await op.getByLabel('Player 1', { exact: true }).press('Enter');
  await k.until('the new name', () => k.state.bracket!.entrants[0].name === 'Nadia Quill-Smith');
  assert.equal(k.state.bracket!.winners[0].filter((w) => w !== null).length, 2);
  await cut.getByText('Nadia Quill-Smith').first().waitFor();
  await shot(k, op, 'control-topcut-edit.png');
  await press(op, 'Done');
  await winner('Nadia Quill-Smith', 'Semifinals').click();
  await winner(q6, 'Semifinals').click();
  await winner(q6, 'Final').click();
  await op.getByText(`${q6} won the top cut.`).waitFor();
  await press(op, 'Show bracket on stream');
  await op.getByText('On stream: Top cut').waitFor();
  assert.equal(k.obs.scene, 'bracket');
  await shot(k, op, 'control-topcut-winner.png');
  step('correct a name without losing results, finish the bracket and show it on stream');

  await press(op, 'Edit players');
  await press(op, 'New bracket');
  await op.locator('input[type=file][accept*=".xlsx"]').last().setInputFiles(csv('standings.csv', [['Rank', 'Name', 'Legend'], ...entrants(20).map((e, i) => [String(20 - i), i === 19 ? 'Doe, Jo' : e.name, e.deck])]));
  await op.getByLabel('Column with the player').waitFor();
  await press(op, 'Use these players');
  await press(op, '8');
  await op.getByText('8 of 8 players. Nobody gets a bye. 12 more names are left out.').waitFor();
  assert.equal(await op.locator('.seeds li > span').first().evaluate((e) => e.firstChild!.textContent), 'Doe, Jo');
  await press(op, 'Make bracket');
  await op.getByRole('heading', { name: 'Make a new bracket?' }).waitFor();
  await op.locator('dialog').getByRole('button', { name: 'Make bracket' }).click();
  await k.until('the bracket from a file', () => k.state.bracket?.entrants.length === 8 && k.state.bracket.entrants[0].name === 'Doe, Jo');
  await press(op, 'Edit players');
  await press(op, 'New bracket');
  await players.fill('');
  await players.evaluate((el) => { const d = new DataTransfer(); d.setData('text/plain', 'Name\tLegend\nAnn\tTide Warden\nBea\tRoot Speaker'); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); });
  await press(op, 'Use these players');
  await op.getByLabel('Or any number from 2 to 32').fill('');
  await op.getByText('2 of 2 players.').waitFor();
  await press(op, 'Keep the current bracket');
  step('players from a file in order of place, a name with a comma, and cells pasted from a spreadsheet');
}

async function onPhones(k: Kit) {
  const phone = await k.open('/control', 390, 844, true, k.standIn);
  await signIn(phone);
  const fits = async (name: string) => {
    for (const width of [320, 390]) {
      await phone.setViewportSize({ width, height: 844 });
      await phone.waitForTimeout(100);
      assert.deepEqual(await thumbs(phone), [], `${name} at ${width}px`);
      await phone.screenshot({ path: join(k.shots, `phone-${name}-${width}.png`), fullPage: true });
    }
  };
  await fits('match');
  await view(phone, 'Metagame');
  await fits('metagame-1');
  const phoneFile = phone.locator('input[type=file][accept*=".xlsx"]').first();
  await phoneFile.setInputFiles(csv('decks-friday.csv', rows));
  await phone.getByRole('heading', { name: 'decks-friday.csv, 40 rows' }).waitFor();
  await fits('metagame-2');
  await press(phone, 'Continue');
  await phone.getByRole('button', { name: 'Merge Tide Wardn into Tide Warden' }).waitFor();
  await fits('metagame-3');
  await press(phone, 'Show on stream');
  await phone.getByText('On stream now.').waitFor();
  await phone.frameLocator('iframe.frame').getByText('39 players').waitFor();
  await fits('metagame-4');

  await view(phone, 'Top cut');
  await phone.getByLabel(/^One player per line/).fill(entrants(32).map((e) => `${e.name}, ${e.deck}`).join('\n'));
  await fits('topcut-1');
  await press(phone, 'Make bracket');
  await phone.getByRole('group', { name: 'Round', exact: true }).waitFor();
  assert.equal(await phone.locator('.rounds > section:visible').count(), 1);
  await phone.getByRole('region', { name: 'Round of 32' }).getByRole('button', { name: /Nadia Quill$/ }).click();
  await k.until('a winner from the phone', () => k.state.bracket!.winners[0][0] === 0);
  await phone.getByRole('group', { name: 'Round', exact: true }).getByRole('button', { name: 'Round of 16' }).click();
  await phone.getByRole('region', { name: 'Round of 16' }).getByText('Nadia Quill').waitFor();
  await fits('topcut-2');
  await press(phone, 'Top half');
  await k.until('the top half', () => k.state.bracket!.half === 'top');
  await press(phone, 'Edit players');
  await fits('topcut-edit');
  await phone.setViewportSize({ width: 1280, height: 900 });
  await press(phone, 'Done');
  await phone.waitForTimeout(100);
  await phone.screenshot({ path: join(k.shots, 'control-topcut-32.png'), fullPage: true });
  step('operator on a phone: every step fits at 390 and 320 wide, one round at a time, and every target is large enough');
}

// ONLY=topCutView runs one part.
const parts = [onStream, metagameView, topCutView, onPhones].map((part, i) => ({ part, offset: 3 + i })).filter(({ part }) => !process.env.ONLY || process.env.ONLY === part.name);
const results = await Promise.allSettled(parts.map(async ({ part, offset }) => { const k = await start(offset); try { await part(k); } finally { await k.close(); } }));
const failed = results.flatMap((r) => (r.status === 'rejected' ? [r.reason] : []));
for (const err of failed) console.error(err);
assert.equal(failed.length, 0, 'see the errors above');
step('no JavaScript errors');
