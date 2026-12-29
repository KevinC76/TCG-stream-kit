/** Browser test: operator, two phones and the overlay. Needs Google Chrome.
 * Uses sample cards; `E2E_REAL=1` uses the real card data in the data folder. */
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
    pokemon: { card: ['Pikachu'] },
    'one-piece': { character: ['Roronoa Zoro'] },
    gundam: { card: ['Gundam'] },
    'hero-rush': { card: ['Hulk - The Devastator'] },
  };
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  mkdirSync(join(data, 'uploads'));
  writeFileSync(join(data, 'uploads', 'card.png'), png);
  const uploads = Object.entries(fixtures).flatMap(([game, kinds]) => Object.entries(kinds).flatMap(([kind, names]) =>
    names.map((name) => ({ id: `upload-${name.toLowerCase().replace(/[^a-z]+/g, '-')}`, game, kind, name, file: 'card.png', version: 1 }))));
  writeFileSync(join(data, 'uploads', 'index.json'), JSON.stringify(uploads));
}
const port = process.env.E2E_PORT ?? '3199';
const base = `http://localhost:${port}`;

let server!: ChildProcess;
async function boot() {
  server = spawn('node', ['server/index.ts'], { cwd: root, env: { ...process.env, PORT: port, OVERLAY_DATA: data, OVERLAY_PIN: '424242' }, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 50; i++) { try { await fetch(`${base}/api/info`); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  throw new Error('server did not start');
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
  step('overlay is transparent');

  await op.getByLabel('PIN').fill('424242');
  await op.getByRole('button', { name: 'Sign in' }).click();
  const panel = (i: number) => op.locator('.player').nth(i);
  const name = async (i: number, v: string) => { const f = panel(i).getByLabel(`Player ${i + 1} name`); await f.fill(v); await f.press('Enter'); };
  await name(0, 'Budi');
  await name(1, 'Maximilian Hartanto Wijaya');
  await op.getByLabel('Event name').fill('Friday Night Riftbound');
  await op.getByLabel('Event name').press('Enter');
  const pick = async (i: number, slot: number, q: string) => {
    await panel(i).locator('.slot').nth(slot).getByRole('button', { name: /^(Choose|Change)$/ }).click();
    const d = op.getByRole('dialog');
    await d.getByRole('searchbox').fill(q);
    await d.locator('.cards li').filter({ hasText: new RegExp(q, 'i') }).first().locator('button').first().click();
    await d.waitFor({ state: 'hidden' });
  };
  await pick(0, 0, 'Bounty Hunter');
  await pick(1, 0, 'Curator');
  await pick(0, 1, 'Altar');
  await pick(1, 1, 'Aspirant');
  await phoneA.getByRole('button', { name: 'Add 1, Budi' }).tap();
  await phoneA.getByRole('button', { name: 'Add 1, Budi' }).tap();
  await phoneB.getByRole('button', { name: /Add 1, Maximilian/ }).tap();
  await Promise.all([ovScore(0, 2), ovScore(1, 1)]);
  step('two phones change the overlay');

  const rounds = panel(1).getByLabel('Round wins', { exact: true });
  await rounds.fill('3');
  await rounds.press('Enter');
  await overlay.locator('.ov-rounds b', { hasText: '3' }).waitFor();
  step('round wins set by hand');

  await op.locator('.panel > .gallery').getByRole('searchbox').fill('Bewitching');
  // The first possible click must already hit a new search result, not an old one.
  await op.locator('.panel > .gallery .cards li button').first().click();
  await overlay.locator('.ov-spot.in img').waitFor();
  await op.getByText(/(Bewitching Spirit|Ahri - Inquisitive): shown on stream/).waitFor();
  await panel(0).getByRole('button', { name: 'Win game', exact: true }).click();
  await overlay.locator('.ov-pips b.on').waitFor();
  await phoneA.getByRole('button', { name: 'Add 1, Budi' }).tap();
  await ovScore(0, 1);
  await shotOverlay('riftbound.png');
  await op.screenshot({ path: join(shots, 'control.png'), fullPage: true });
  await phoneA.screenshot({ path: join(shots, 'phone.png') });
  await phoneB.screenshot({ path: join(shots, 'phone-landscape.png') });
  step('spotlight and game wins');

  server.kill('SIGTERM');
  await phoneA.getByText('Connection lost').waitFor();
  assert.ok(await phoneA.getByRole('button', { name: 'Add 1, Budi' }).isDisabled());
  await overlay.locator('.ov-plate').first().waitFor();
  await boot();
  await phoneA.getByRole('button', { name: 'Add 1, Budi' }).tap();
  await ovScore(0, 2);
  await op.getByText('Connected', { exact: true }).waitFor();
  await panel(0).getByRole('button', { name: '−1' }).click();
  await ovScore(0, 1);
  step('server restart: score kept, everyone reconnects, operator stays signed in');

  if (process.platform !== 'win32') {
    server.kill('SIGSTOP'); // the network goes silent without closing, like lost Wi-Fi
    await phoneA.getByText('Connection lost').waitFor({ timeout: 13_000 });
    server.kill('SIGCONT');
    await phoneA.getByRole('button', { name: 'Add 1, Budi' }).tap();
    await ovScore(0, 2);
    step('silent network is detected, then recovers');
  }

  // Budi already has a game win, so switching games must ask first.
  await op.getByRole('button', { name: 'Flesh and Blood' }).click();
  await op.getByRole('button', { name: 'Cancel' }).click();
  assert.equal(await op.locator('.control').getAttribute('data-game'), 'riftbound');
  await op.getByRole('button', { name: 'Flesh and Blood' }).click();
  await op.getByRole('button', { name: 'Switch game' }).click();
  await phoneA.getByText('The table is playing Flesh and Blood').waitFor();
  await phoneA.getByRole('link', { name: 'Open Flesh and Blood score' }).tap();
  const minus = phoneA.getByRole('button', { name: 'Subtract 1, Budi' });
  const press = async (x = 0) => { const b = (await minus.boundingBox())!; await phoneA.mouse.move(b.x + b.width / 2 + x, b.y + b.height / 2); };
  await press();
  await phoneA.mouse.down();
  await phoneA.waitForTimeout(700);
  await phoneA.mouse.up();
  await Promise.all([ovScore(0, 35), ovScore(1, 40)]);
  step('holding a button subtracts exactly 5');

  // Two players touch one phone at once, then one finger is held and slides off the button.
  const cdp = await phoneA.context().newCDPSession(phoneA);
  const at = async (label: string, id: number, dy = 0) => { const b = (await phoneA.getByRole('button', { name: label }).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 + dy, id }; };
  const touch = (type: string, touchPoints: object[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints } as never);
  const [one, two] = [await at('Subtract 1, Budi', 1), await at('Subtract 1, Maximilian', 2)];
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
  step('two fingers at once both count, sliding off cancels, the keyboard still works');

  // A phone changes the score while the operator is typing.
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
  await ovScore(0, 31); // the operator's entry is reverted, the phone tap still counts
  step('operator typing is not overwritten by phone taps');
  await pick(0, 0, 'Bravo');
  await pick(1, 0, 'Arakni');
  await shotOverlay('fab.png');
  await phoneA.screenshot({ path: join(shots, 'phone-fab.png') });
  step('FAB starts at 40');

  for (const [label, game, start, name] of [['Pokémon', 'pokemon', 6, 'Pikachu'], ['One Piece', 'one-piece', 5, 'Roronoa Zoro'], ['Gundam', 'gundam', 6, 'Gundam']] as const) {
    await op.locator('.tabs').getByRole('button', { name: label }).click();
    await op.locator(`.control[data-game=${game}]`).waitFor();
    await ovScore(0, start);
    await pick(0, 0, name);
    await overlay.locator('.side-0 .ov-portrait .ov-crop img').waitFor({ timeout: 15_000 });
    await phoneB.goto(`${base}/score/${game}`);
    await phoneB.getByRole('button', { name: /^Subtract 1/ }).first().tap();
    await ovScore(0, start - 1);
    await shotOverlay(`${game}.png`);
  }
  step('Pokémon, One Piece and Gundam: starting score, main card and phone');

  await op.locator('.tabs').getByRole('button', { name: 'Marvel Hero Rush' }).click();
  await op.locator('.control[data-game=hero-rush]').waitFor();
  await ovScore(0, 0);
  await pick(0, 0, 'Hulk - The Devastator');
  await op.locator('#cards input[type=search]').fill('Hulk - The Devastator');
  await op.locator('#cards').getByRole('button', { name: /^Hulk - The Devastator/ }).first().click();
  await overlay.locator('.ov-spot.in').waitFor();
  assert.equal(await op.getByLabel('Points to win').inputValue(), '9');
  assert.match(await overlay.locator('.ov-mid small').innerText(), /9 rush points/i);
  await phoneB.goto(`${base}/score/hero-rush`);
  await phoneB.getByRole('button', { name: /^Add 1/ }).first().tap();
  await ovScore(0, 1);
  await shotOverlay('hero-rush.png');
  await phoneB.screenshot({ path: join(shots, 'phone-hero-rush.png') });
  step('Hero Rush: counts up to 9 Rush Points, main card, spotlight and phone');

  await op.locator('.tabs').getByRole('button', { name: 'Yu-Gi-Oh!' }).click();
  await ovScore(0, 8000);
  await Promise.all([phoneA, phoneB].map((p) => p.goto(`${base}/score/yugioh`)));
  const key = (p: Page, label: string, player = 'Budi') => p.getByRole('button', { name: `${label}, ${player}`, exact: true });
  const other = 'Maximilian Hartanto Wijaya';
  for (const k of ['1', '2', '00', 'Subtract']) await key(phoneA, k).tap();
  await ovScore(0, 6800);
  for (const k of ['Amount plus 500', 'Amount plus 100', '9', 'Delete last digit', 'Add']) await key(phoneB, k, other).tap();
  await ovScore(1, 8600);
  await op.locator('.big-score input').first().fill('2501');
  await op.locator('.big-score input').first().press('Enter');
  await phoneA.locator('output', { hasText: /^2501$/ }).waitFor();
  await key(phoneA, 'Halve Life Points').tap();
  await ovScore(0, 1251);
  await panel(0).getByRole('button', { name: '+1000', exact: true }).click();
  await ovScore(0, 2251);
  const [left, right] = [await at('5, Budi', 1), await at(`7, ${other}`, 2)];
  await touch('touchStart', [left]);
  await touch('touchStart', [left, right]);
  await touch('touchEnd', [right]);
  await touch('touchEnd', []);
  await phoneA.locator('.amount', { hasText: /^5$/ }).waitFor();
  await phoneA.locator('.amount', { hasText: /^7$/ }).waitFor();
  await op.locator('.big-score input').first().fill('99999');
  await op.locator('.big-score input').first().press('Enter');
  await ovScore(0, 99999);
  for (const [width, height] of [[360, 640], [640, 360], [320, 568], [568, 320]]) {
    await phoneB.setViewportSize({ width, height });
    await phoneB.waitForTimeout(150);
    const bad = await phoneB.evaluate(() => {
      const r = document.documentElement;
      const small = [...document.querySelectorAll('.score button')].map((b) => b.getBoundingClientRect()).filter((b) => b.width < 43.9 || b.height < 43.9 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1);
      return small.length + Number(r.scrollWidth > innerWidth || r.scrollHeight > innerHeight);
    });
    assert.equal(bad, 0, `number pad at ${width}x${height}`);
  }
  await phoneA.screenshot({ path: join(shots, 'phone-yugioh.png') });
  await shotOverlay('yugioh.png');
  step('Yu-Gi-Oh!: number pad, Half, two fingers at once, five digits and small phones');

  const timer = op.locator('#timer');
  const clock = overlay.locator('.ov-mid .clock');
  const secs = async (p: Page) => (await p.locator('.clock').first().innerText()).split(':').reduce((t, n) => t * 60 + Number(n), 0);
  const length = async (n: number) => { const f = timer.getByLabel('Length in minutes'); await f.fill(String(n)); await f.press('Enter'); };
  await length(30);
  await overlay.locator('.ov-mid .clock', { hasText: /^30:00$/ }).waitFor();
  await timer.getByRole('button', { name: 'Start' }).click();
  await overlay.locator('.ov-mid .clock', { hasText: /^29:5\d$/ }).waitFor();
  const wrong = await open('/', 390, 844, true);
  await wrong.addInitScript(() => { const now = Date.now; Date.now = () => now() - 3 * 3_600_000; });
  await wrong.goto(`${base}/score/yugioh`);
  const [a, b] = await Promise.all([secs(overlay), secs(wrong)]);
  assert.ok(Math.abs(a - b) <= 1, `overlay ${a}s, phone with a wrong clock ${b}s`);
  await wrong.context().close();
  server.kill('SIGTERM');
  await phoneA.getByText('Connection lost').waitFor();
  assert.ok(await key(phoneA, '5').isDisabled());
  const [cut, stopped] = [await secs(overlay), Date.now()];
  await overlay.waitForTimeout(1500);
  await boot();
  await op.getByText('Connected', { exact: true }).waitFor();
  const lost = cut - await secs(overlay);
  assert.ok(Math.abs(lost - (Date.now() - stopped) / 1000) <= 1.5, `clock moved ${lost}s over a restart`);
  await timer.getByRole('button', { name: 'Pause' }).click();
  await timer.getByRole('button', { name: 'Start' }).waitFor();
  await overlay.waitForTimeout(200);
  const paused = await secs(overlay);
  await overlay.waitForTimeout(1300);
  assert.equal(await secs(overlay), paused);
  await timer.getByRole('button', { name: '+1 min' }).click();
  await overlay.waitForFunction((n) => document.querySelector('.clock')!.textContent!.startsWith(String(n)), Math.floor(paused / 60) + 1);
  step('timer: start, pause, +1 min, a phone with a wrong clock and a server restart');

  await length(1);
  await timer.getByRole('button', { name: '−1 min' }).click();
  await overlay.locator('.clock.over', { hasText: 'Time0:00' }).waitFor();
  await timer.locator('button:disabled', { hasText: 'Start' }).waitFor();
  const countdown = await open('/waiting', 1920, 1080);
  await countdown.locator('header .clock.over').waitFor();
  await shotOverlay('timer-over.png');
  await timer.getByRole('switch', { name: 'Use timer' }).click();
  for (const p of [overlay, countdown, phoneA]) await p.locator('.clock').waitFor({ state: 'detached' });
  assert.equal(await clock.count(), 0);
  assert.equal(await overlay.locator('.ov-mid').evaluate((e) => (e as HTMLElement).offsetHeight), 138);
  await timer.getByRole('button').first().waitFor({ state: 'detached' });
  await countdown.close();
  step('timer: 0:00 is marked, and off leaves nothing on the overlay, waiting screen and phones');

  await op.getByRole('button', { name: 'Duel Masters' }).click();
  await ovScore(0, 5);
  await op.getByRole('button', { name: 'Magic: The Gathering' }).click();
  await ovScore(0, 20);
  await op.locator('.control[data-game=mtg]').waitFor();
  await op.locator('.panel > .gallery').getByRole('searchbox').fill('Sol Ring');
  await op.locator('.panel > .gallery .cards li').filter({ hasText: /^Sol Ring/ }).locator('button').first().click();
  await overlay.locator('.ov-spot.in img').waitFor({ timeout: 15_000 });
  await shotOverlay('mtg.png');
  step('MTG: Scryfall search and spotlight');
  await pick(1, 0, 'Sol Ring');
  await overlay.locator('.side-1 .ov-portrait .ov-crop img').waitFor();
  step('MTG Standard: a key card beside the player');
  if (process.env.E2E_REAL) {
    const gallery = op.locator('.panel > .gallery');
    await gallery.getByRole('searchbox').fill('');
    await gallery.getByRole('button', { name: 'Red' }).click();
    await gallery.getByRole('button', { name: 'Green' }).click();
    await gallery.locator('.cards li').nth(20).waitFor({ timeout: 15000 });
    assert.equal(await gallery.locator('.colors button[aria-pressed=true] img').count(), 2);
    await op.screenshot({ path: join(shots, 'filter-mtg.png') });
    await gallery.getByRole('button', { name: 'Clear filter' }).click();
    step('MTG colour filter without typing a name');
  }
  // One image that fails to load must not blank the next card.
  const png2 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const [bad, good] = await Promise.all(['Broken upload', 'Intact upload'].map(async (name) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ game: 'mtg', kind: 'card', name })) f.append(k, v);
    f.append('file', new Blob([new Uint8Array(png2)]), 'a.png');
    return (await fetch(`${base}/api/upload`, { method: 'POST', body: f, headers: { 'x-pin': '424242' } })).json();
  }));
  await overlay.route(`**${bad.image.split('?')[0]}*`, (route) => route.abort());
  const pickCard = async (name: string) => { await op.locator('.panel > .gallery').getByRole('searchbox').fill(name); await op.locator('.panel > .gallery .cards').getByRole('button', { name }).click(); };
  await pickCard('Broken upload');
  await overlay.locator('.ov-spot p', { hasText: 'Broken upload' }).waitFor();
  await pickCard('Intact upload');
  await overlay.locator(`.ov-spot img[src="${good.image}"]`).waitFor();
  step('a failed image shows the card name, and the next card still appears');
  await op.getByRole('button', { name: 'Turn face down', exact: true }).last().click();
  await overlay.locator('.ov-spot:not(.in) .ov-back').waitFor();
  step('spotlight flips to the card back');

  await op.getByLabel('Format').selectOption('commander');
  await overlay.locator('.multi .side-3 .ov-score span', { hasText: /^40$/ }).waitFor();
  await phoneB.goto(`${base}/score/mtg`);
  await phoneB.getByRole('button', { name: 'Subtract 1, Player 4' }).tap();
  await ovScore(3, 39);
  await shotOverlay('commander.png');
  await phoneA.goto(`${base}/score/mtg`);
  await phoneA.locator('.score.n4').waitFor();
  await phoneA.screenshot({ path: join(shots, 'phone-4.png') });
  step('Commander: four players on the overlay and phones');

  // Phones are the main device: nothing may leave the screen and no number may cover a button.
  for (let i = 0; i < 65; i++) await op.getByRole('button', { name: '+1', exact: true }).first().click();
  for (const [width, height] of [[320, 568], [390, 664], [568, 320], [740, 360]]) {
    await phoneA.setViewportSize({ width, height });
    await phoneA.waitForTimeout(150);
    const bad = await phoneA.evaluate(() => {
      const out: string[] = [];
      const root = document.documentElement;
      if (root.scrollWidth > innerWidth + 1 || root.scrollHeight > innerHeight + 1) out.push(`page ${root.scrollWidth}x${root.scrollHeight}`);
      for (const o of document.querySelectorAll('output')) {
        const range = document.createRange();
        range.selectNodeContents(o);
        const t = range.getBoundingClientRect();
        for (const b of o.parentElement!.querySelectorAll('button')) {
          const r = b.getBoundingClientRect();
          if (r.height < 44 || r.width < 44) out.push(`button ${Math.round(r.width)}x${Math.round(r.height)}`);
          if (t.left < r.right - 1 && t.right > r.left + 1 && t.top < r.bottom - 8 && t.bottom > r.top + 8) out.push(`number ${o.textContent} covers a button`);
        }
      }
      return out;
    });
    assert.deepEqual(bad, [], `${width}x${height}`);
  }
  step('score page fits small and large phones, portrait and landscape');

  const wait = op.locator('#waiting');
  const hero = wait.locator('.slot').first();
  const waitingPage = await open('/waiting', 1920, 1080);
  if (await hero.getByRole('button', { name: 'Choose' }).count()) await hero.getByRole('button', { name: 'Choose' }).click();
  else await panel(0).getByRole('button', { name: 'Change' }).first().click();
  const dialog = op.locator('dialog[open]');
  await dialog.getByText('Upload your own image').click();
  await dialog.getByLabel('New card name').fill('Test Hero');
  await dialog.getByLabel('Image file').setInputFiles({ name: 'hero.png', mimeType: 'image/png', buffer: png2 });
  await dialog.getByRole('button', { name: 'Upload image' }).click();
  await waitingPage.locator('.wt-card img').first().waitFor();
  await wait.getByRole('button', { name: 'Be right back' }).click();
  await wait.getByRole('button', { name: 'Show waiting screen' }).click();
  await overlay.locator('.wt h1', { hasText: 'Be right back' }).waitFor();
  await hero.getByText('Test Hero').waitFor();
  await hero.getByRole('button', { name: 'Add video' }).click();
  await hero.getByLabel('Upload a video').setInputFiles({ name: 'fake.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not a video') });
  await hero.getByRole('alert').waitFor();
  await hero.getByLabel('Upload a video').setInputFiles(join(root, 'test', 'loop.webm'));
  await hero.getByText('Video: loop.webm').waitFor();
  for (const p of [overlay, waitingPage]) await p.waitForFunction(() => { const v = document.querySelector<HTMLVideoElement>('.wt-video'); return v && !v.paused && v.currentTime > 0; });
  await hero.getByRole('slider').fill('100');
  await overlay.waitForFunction(() => document.querySelector<HTMLVideoElement>('.wt-video')!.style.objectPosition.startsWith('100%'));
  await hero.getByRole('slider').fill('0');
  await overlay.waitForFunction(() => document.querySelector<HTMLVideoElement>('.wt-video')!.style.objectPosition.startsWith('0%'));
  await shotOverlay('waiting.png');
  await hero.getByRole('button', { name: 'Remove video' }).click();
  await overlay.locator('.wt-video').waitFor({ state: 'detached' });
  await hero.getByRole('button', { name: 'Add video' }).click();
  await hero.getByRole('button', { name: 'loop.webm' }).click();
  await overlay.locator('.wt-video').waitFor();
  await hero.getByRole('button', { name: 'Remove video' }).click();
  await wait.getByRole('button', { name: 'Back to the match' }).click();
  await overlay.locator('.wt').waitFor({ state: 'detached' });
  await waitingPage.locator('.wt').waitFor();
  await waitingPage.close();
  step('waiting screen: headline, hero video uploaded and picked from the folder, and back to the match');

  const op2 = await open('/control', 1366, 768);
  await op2.getByLabel('PIN').fill('424242');
  await op2.getByRole('button', { name: 'Sign in' }).click();
  await op2.getByLabel('Event name').fill('From laptop 2');
  await op2.getByLabel('Event name').press('Enter');
  await op.waitForFunction(() => [...document.querySelectorAll('input')].some((i) => i.value === 'From laptop 2'));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const logo = { name: 'logo.png', mimeType: 'image/png', buffer: png };
  await Promise.all([op.getByLabel(/^Store and sponsor logos/).setInputFiles(logo), op2.getByLabel(/^Store and sponsor logos/).setInputFiles(logo)]);
  await Promise.all([op, op2, overlay].map((p) => p.locator('.logos li, .ov-logos > div').nth(1).waitFor()));
  const logos = await Promise.all([op, op2, overlay].map((p) => p.locator('.logos li img, .ov-logos img').evaluateAll((l) => l.map((i) => i.getAttribute('src')).join())));
  assert.equal(new Set(logos).size, 1);
  await op2.locator('.panel > .gallery').getByRole('searchbox').fill('Laptop Card');
  await op.getByText('Upload your own image').click();
  await op.getByLabel('New card name').fill('Laptop Card One');
  await op.getByLabel('Image file').setInputFiles(logo);
  await op.getByRole('button', { name: 'Upload image' }).click();
  await op2.locator('.panel > .gallery .cards li', { hasText: 'Laptop Card One' }).waitFor();
  step('two operator laptops: fields, logos and gallery always match');

  // Windows that are not 16:9 must not leave empty space on the right.
  await overlay.setViewportSize({ width: 1700, height: 700 });
  await overlay.waitForTimeout(200);
  const gap = await overlay.evaluate(() => innerWidth * 0.75 - Math.max(...[...document.querySelectorAll('.ov-plate')].map((e) => e.getBoundingClientRect().right)));
  assert.ok(Math.abs(gap) < 1, `player bars are ${gap}px off 3/4 of the screen`);
  step('player bars are exactly 3/4 wide, also in windows that are not 16:9');
  assert.deepEqual(errors, []);
  step('no JavaScript errors');
} finally {
  await browser.close();
  if (process.platform !== 'win32') server.kill('SIGCONT');
  server.kill();
  rmSync(data, { recursive: true, force: true });
}
