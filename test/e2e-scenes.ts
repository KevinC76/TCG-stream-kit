/** Browser test of what viewers see and of the Stream view: layouts, switches, backgrounds, casters and the OBS panel.
 * OBS itself is a stand-in here; test/obs.test.ts checks the real conversation with it. */
import { join } from 'node:path';
import assert from 'node:assert/strict';
import type { Page, WebSocketRoute } from 'playwright';
import type { Action, MatchState } from '../shared/game.ts';
import { casterCamera, layoutFor, playerCamera, tableCamera, type Layout, type ObsStatus, type Rect } from '../shared/scenes.ts';
import { PIN, png, startKit, step } from './e2e-kit.ts';

const kit = await startKit(1);
const { base, shots, errors, open } = kit;

/** A second operator without a screen, so setting up a scene costs no clicks. */
const socket = new WebSocket(`${base.replace('http', 'ws')}/ws`);
let state!: MatchState;
socket.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === 'state') state = m.state; };
await new Promise((r) => { socket.onopen = r; });
socket.send(JSON.stringify({ type: 'auth', pin: PIN }));
const act = (...actions: Action[]) => { for (const action of actions) socket.send(JSON.stringify({ type: 'action', action })); };

let obs: ObsStatus = { seq: 0, connected: false, problem: 'OBS is closed.', scene: null, cameras: [], chosen: { table: null, caster1: null, caster2: null, player1: null, player2: null }, unsent: [], needsBrowserSource: false, busy: false };
const calls: string[] = [];
const sockets = new Set<WebSocketRoute>();
/** What the server does when something changes in OBS. */
const push = (change: Partial<ObsStatus>) => { obs = { ...obs, ...change }; for (const ws of sockets) ws.send(JSON.stringify({ type: 'obs', status: obs })); };
let answerSend = async (_moved: string): Promise<{ status?: number; json: object }> => ({ json: obs });
let picture = '';
const standIn = async (p: Page) => {
  await p.routeWebSocket(/\/ws\?/, (ws) => {
    // The real server says that OBS is off, which would overwrite the stand-in.
    ws.connectToServer().onMessage((m) => { if (JSON.parse(String(m)).type !== 'obs') ws.send(m); });
    sockets.add(ws);
  });
  await p.route('**/api/obs**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/obs', '');
    const body = route.request().postDataJSON();
    assert.equal(route.request().headers()['x-pin'], PIN);
    if (path) calls.push(`${path} ${JSON.stringify(body)}`);
    if (path === '/send') return route.fulfill(await answerSend(body.moved));
    if (path === '/scene' && body.scene === 'waiting') return route.fulfill({ status: 400, json: { error: 'Press Send to OBS first.' } });
    if (path === '/scene') obs = { ...obs, scene: body.scene };
    if (path === '/cameras') obs = { ...obs, chosen: body, unsent: ['Caster camera 2: Webcam B'] };
    return route.fulfill({ json: obs });
  });
  await p.route('**/api/upload', (route) => (/name="kind"\r\n\r\nbackground/.test(route.request().postDataBuffer()!.toString('latin1')) ? route.fulfill({ json: { url: picture } }) : route.continue()));
};
const signIn = async (p: Page) => { await p.getByLabel('PIN').fill(PIN); await p.getByRole('button', { name: 'Sign in' }).click(); await p.locator('.control').waitFor(); };
const view = (p: Page, name: string) => p.getByRole('navigation', { name: 'Views' }).getByRole('button', { name }).click();
/** Green stands in for whatever is behind the page in OBS. */
const shot = async (p: Page, name: string) => {
  await p.evaluate(() => { document.documentElement.style.background = '#7d8a72'; });
  await p.screenshot({ path: join(shots, name) });
  await p.evaluate(() => { document.documentElement.style.background = ''; });
};
/** Boxes of everything that matches, on the 1920x1080 canvas. */
const boxes = (p: Page, selector: string): Promise<Rect[]> => p.locator(selector).evaluateAll((l) => l.map((e) => { const { x, y, width, height } = e.getBoundingClientRect(); return { x, y, width, height }; }));
const covers = (a: Rect, b: Rect) => a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;

try {
  const file = new FormData();
  file.append('kind', 'logo');
  file.append('file', new Blob([new Uint8Array(png)]), 'logo.png');
  const [overlay, caster, op, uploaded] = await Promise.all([
    open('/overlay', 1920, 1080), open('/caster', 1920, 1080), open('/control', 1280, 900, false, standIn),
    fetch(`${base}/api/upload`, { method: 'POST', body: file, headers: { 'x-pin': PIN } }).then((r) => r.json()),
  ]);
  picture = uploaded.url;
  /** Player cameras is Two sides with a hole in each panel. */
  const look = (layout: Layout) => (layout === 'faces' ? '[data-layout=sides].faces' : `[data-layout=${layout}]:not(.faces)`);
  const shown = (layout: Layout) => overlay.locator(`.ov${look(layout)}`).waitFor();

  await signIn(op);
  await op.locator('.live', { hasText: 'OBS not connected' }).waitFor();
  await op.locator('#timer').waitFor();
  await view(op, 'Stream');
  await op.reload();
  await op.getByRole('heading', { name: 'Match layout' }).waitFor();
  assert.equal(await op.locator('#timer').count(), 0);
  step('operator: the Stream view survives a reload');

  const sendButton = op.getByRole('button', { name: 'Send to OBS' });
  const sceneButton = (name: string) => op.getByRole('group', { name: 'Scenes' }).getByRole('button', { name });
  const layoutRadio = (name: string) => op.getByRole('radiogroup', { name: 'Match layout' }).getByRole('radio', { name });
  await op.getByText('OBS is closed.').waitFor();
  await op.getByText('WebSocket Server Settings').waitFor();
  assert.ok(await sendButton.isDisabled() && await sceneButton('Caster').isDisabled());
  await layoutRadio('Two sides').click({ force: true });
  await op.getByText('x 320, y 180, 1280 × 720').waitFor();
  await shown('right');
  await op.getByRole('button', { name: 'Use it without OBS' }).click();
  await shown('sides');
  await op.screenshot({ path: join(shots, 'stream-offline.png'), fullPage: true });
  step('without OBS: the steps to connect, and a layout can still be used');

  const cameras = [{ id: 'a', name: 'Webcam A' }, { id: 'b', name: 'Webcam B' }];
  obs = { ...obs, connected: true, problem: null, needsBrowserSource: true, cameras, chosen: { table: 'a', caster1: null, caster2: null, player1: null, player2: null } };
  await op.getByRole('button', { name: 'Try again' }).click();
  await op.getByText('only the first time on a Mac').waitFor();
  await op.locator('.live', { hasText: 'one step left' }).waitFor();
  assert.ok(await sendButton.isDisabled());
  await op.getByRole('button', { name: 'I added it' }).click();
  await op.getByRole('alert').filter({ hasText: 'TCG Overlay' }).waitFor();
  answerSend = async () => { obs = { ...obs, needsBrowserSource: false, scene: 'match' }; return { json: obs }; };
  await op.getByRole('button', { name: 'I added it' }).click();
  await op.getByText(/^OBS has the newest version\. Last sent at/).waitFor();
  await op.locator('.live', { hasText: 'On stream: Match' }).waitFor();
  step('first time on a Mac: one step by hand, then the scenes are made');

  await layoutRadio('Full camera').click({ force: true });
  push({ unsent: ['Layout: Full camera'] });
  await op.getByText('Not sent yet').waitFor();
  await op.getByText('Layout: Full camera').waitFor();
  await shown('sides');
  answerSend = async () => ({ status: 409, json: { moved: ['TCG Table Camera in TCG Match'] } });
  await sendButton.click();
  const dialog = op.getByRole('dialog', { name: 'You moved things in OBS' });
  await dialog.getByText('TCG Table Camera in TCG Match').waitFor();
  assert.equal(await op.evaluate(() => document.activeElement!.textContent), 'Keep my position');
  await op.screenshot({ path: join(shots, 'stream-moved.png') });
  let finish = () => {};
  answerSend = async () => { await new Promise<void>((r) => { finish = r; }); act({ type: 'applyLayout' }); obs = { ...obs, unsent: [] }; return { json: obs }; };
  await op.keyboard.press('Enter');
  await op.locator('button:disabled', { hasText: 'Sending…' }).waitFor();
  assert.equal(calls.at(-1), '/send {"moved":"keep"}');
  finish();
  await op.getByText('OBS has the newest version').waitFor();
  await shown('full');
  answerSend = async () => ({ status: 502, json: { error: 'OBS stopped answering.' } });
  await sendButton.click();
  await op.getByRole('alert').filter({ hasText: 'OBS stopped answering.' }).waitFor();
  step('Send to OBS: the list, sending, things moved by hand, up to date and an error');

  await sceneButton('Caster').click();
  await op.locator('.live', { hasText: 'On stream: Caster' }).waitFor();
  await sceneButton('Waiting').click();
  await op.getByRole('alert').filter({ hasText: 'Press Send to OBS first.' }).waitFor();
  push({ scene: null });
  await op.locator('.live', { hasText: 'your own scene' }).waitFor();
  push({ scene: 'match' });
  act({ type: 'waiting', on: true });
  await op.locator('.live', { hasText: 'On stream: Waiting' }).waitFor();
  await sceneButton('Match').click();
  await overlay.locator('.wt').waitFor({ state: 'detached' });
  await op.getByLabel('Caster camera 2').selectOption({ label: 'Webcam B' });
  await op.getByText('Caster camera 2: Webcam B').waitFor();
  assert.equal(calls.at(-1), '/cameras {"table":"a","caster1":null,"caster2":"b","player1":null,"player2":null}');
  step('scenes: switching, an error, a scene of your own, the waiting screen, and the cameras');

  // Everything the overlay draws must stay on the canvas and out of the camera picture.
  const long = ['Maximiliana Featherstone-Okonkwo', 'Bartholomew van der Westhuizen-Smythe', 'Wilhelmina Abercrombie-Hollingsworth', 'Konstantinos Papadimitropoulos-Reyes'];
  act({ type: 'timer', op: 'on' }, { type: 'setText', field: 'eventName', value: 'Northern Regional Championship and Winter Open' });
  for (const [game, format, sides] of [['riftbound', 'match', 2], ['riftbound', '2v2', 2], ['yugioh', 'advanced', 2], ['mtg', 'commander', 4], ['riftbound', 'skirmish', 3], ['riftbound', 'war', 4]] as const) {
    act({ type: 'setGame', game }, { type: 'setFormat', format }, ...long.map((name, seat) => ({ type: 'setName', seat, name }) as const));
    if (game === 'yugioh') act({ type: 'setScore', game, side: 0, value: 12500 });
    for (const picked of ['right', 'full', 'sides', 'faces'] as const) {
      act({ type: 'pickLayout', layout: picked }, { type: 'applyLayout' });
      const layout = layoutFor(picked, sides);
      const where = `${game} ${format} ${picked}`;
      await overlay.locator(`.ov[data-game=${game}]${look(layout)} .side-${sides - 1}`).waitFor();
      await overlay.locator(`.side-${sides}`).waitFor({ state: 'detached' });
      const camera = tableCamera(picked, sides, state.scenes.show);
      const faces = layout === 'faces' ? [playerCamera(0), playerCamera(1)] : [];
      const parts = await boxes(overlay, '.ov-plate, .ov-score, .ov-mid, .ov-field, .ov-portrait > div');
      for (const b of parts) {
        assert.ok(b.x > -1 && b.y > -1 && b.x + b.width < 1921 && b.y + b.height < 1081, `${where}: something is off the canvas ${JSON.stringify(b)}`);
        if (layout !== 'full') assert.ok(!covers(b, camera), `${where}: something covers the camera ${JSON.stringify(b)}`);
        for (const face of faces) assert.ok(!covers(b, face), `${where}: something covers a face ${JSON.stringify(b)}`);
      }
      if (faces.length) for (const side of [0, 1]) {
        const [hole, plate] = [(await boxes(overlay, `.side-${side} .ov-portraits`))[0], await boxes(overlay, `.side-${side} :is(.ov-plate, .ov-fields)`)];
        assert.deepEqual([hole.x, hole.y, hole.width, hole.height], [faces[side].x, 0, 320, 500], where);
        assert.equal(Math.round(Math.max(...plate.map((b) => b.y + b.height))), 1080, `${where}: the panel ends above the bottom`);
      }
      const [mid] = await boxes(overlay, '.ov-mid');
      for (const b of await boxes(overlay, '.ov-plate, .ov-field')) assert.ok(!covers(b, mid), `${where}: the middle box covers a player`);
      const tall = await overlay.locator('.ov-id').evaluateAll((l) => l.filter((e) => e.scrollHeight > e.parentElement!.clientHeight).length);
      assert.equal(tall, 0, `${where}: a name is taller than its plate`);
      if (layout === picked) await shot(overlay, `layout-${picked}-${game}-${format}.png`);
    }
  }
  await op.getByText('Full camera has no room').waitFor({ state: 'detached' });
  act({ type: 'pickLayout', layout: 'full' }, { type: 'applyLayout' });
  await op.getByText('Full camera has no room for 4 players').waitFor();
  assert.ok(await layoutRadio('Full camera').isDisabled());
  step('four layouts with 2, 3 and 4 players, teams and long names: nothing covers the camera');

  act({ type: 'setGame', game: 'pokemon' }, { type: 'addLogo', url: picture });
  const toggle = (name: string) => op.getByRole('switch', { name }).click();
  for (const layout of ['right', 'full', 'sides', 'faces'] as const) {
    act({ type: 'pickLayout', layout }, { type: 'applyLayout' });
    await shown(layout);
    const wins = layout === 'right' ? '.ov-rounds' : '.ov-player .ov-wins';
    for (const [name, selector] of [['Timer', '.clock'], ['Event name', '.ov-mid > p'], ['Round wins', wins], ['Logos', '.ov-logos'], ['Card', '.ov-spot']]) {
      await overlay.locator(selector).first().waitFor({ state: 'attached' });
      await toggle(name);
      await overlay.locator(selector).first().waitFor({ state: 'detached' });
    }
    await shot(overlay, `off-${layout}.png`);
    if (layout === 'right') {
      const plates = await boxes(overlay, '.ov-plate');
      assert.deepEqual([plates[0].x, Math.round(plates[1].x + plates[1].width)], [0, 1920], 'without card and logos the bars use the full width');
      await toggle('Logos');
      await overlay.locator('.only-logos .ov-logos').waitFor();
      await toggle('Logos');
      await toggle('Card');
      await overlay.locator('.only-card .ov-spot-card').waitFor();
      const [card] = await boxes(overlay, '.only-card .ov-spot-card');
      assert.ok(Math.abs(card.y + card.height / 2 - 540) < 12, 'the card alone is in the middle of the column');
      await toggle('Card');
    }
    for (const name of ['Timer', 'Event name', 'Round wins', 'Logos', 'Card']) await toggle(name);
  }
  step('every switch takes its part away in every layout and leaves no gap');

  act({ type: 'timer', op: 'length', minutes: 30 }, { type: 'timer', op: 'start' });
  await overlay.locator('.clock:not(.paused)', { hasText: /^29:5\d$/ }).waitFor();
  act({ type: 'timer', op: 'pause' });
  await overlay.locator('.clock.paused', { hasText: 'Paused' }).waitFor();
  step('a paused clock says so');

  const [behind, behindCaster] = await Promise.all([open('/background/match', 1920, 1080), open('/background/caster', 1920, 1080)]);
  const pickBackground = (name: string) => op.getByRole('radiogroup', { name: 'Background' }).getByRole('radio', { name, exact: true }).click({ force: true });
  const fill = (p: Page) => p.locator('.bg').evaluate((e) => (e as HTMLElement).style.background);
  assert.equal(await fill(behind), 'rgb(20, 23, 28)');
  await pickBackground('Pokémon');
  await behind.locator('.bg[data-theme=pokemon] .shape').waitFor();
  await shot(behind, 'background-theme.png');
  await pickBackground('Gradient');
  await op.getByLabel('Top left colour').fill('#112233');
  await behind.waitForFunction(() => document.querySelector<HTMLElement>('.bg')?.style.background.includes('rgb(17, 34, 51)'));
  await pickBackground('Your picture');
  await op.getByText('does not change until you choose a picture').waitFor();
  await behind.locator('.bg[style*=gradient]').waitFor();
  await op.getByLabel('Choose a picture').setInputFiles({ name: 'shop.png', mimeType: 'image/png', buffer: png });
  await behind.locator(`.bg img[src="${picture}"]`).waitFor();
  await op.getByLabel('Darkness: 55%').fill('80');
  await behind.waitForFunction(() => document.querySelector<HTMLElement>('.dark')?.style.opacity === '0.8');
  await op.getByLabel('Use for').selectOption({ label: 'Caster' });
  await pickBackground('One colour');
  await op.getByLabel('Colour', { exact: true }).fill('#1b3a4b');
  await behindCaster.waitForFunction(() => document.querySelector<HTMLElement>('.bg')?.style.background === 'rgb(27, 58, 75)');
  await behind.locator('.bg img').waitFor();
  await op.screenshot({ path: join(shots, 'stream.png'), fullPage: true });
  await op.getByRole('button', { name: 'Use the background for all scenes' }).click();
  await behindCaster.locator('.bg img').waitFor();
  await op.getByLabel('Use for').selectOption({ label: 'All scenes' });
  const wait = await open('/waiting', 1920, 1080);
  await wait.locator('.wt > .bg img').waitFor();
  await pickBackground('Transparent');
  for (const p of [behind, behindCaster]) await p.locator('.bg').waitFor({ state: 'detached' });
  assert.equal(await behind.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgba(0, 0, 0, 0)');
  assert.equal(await wait.locator('.wt').evaluate((e) => getComputedStyle(e).backgroundColor), 'rgb(20, 23, 28)');
  await Promise.all([behind, behindCaster, wait].map((p) => p.close()));
  step('backgrounds: theme, colour, gradient, picture with darkness, transparent, and one scene with its own');

  act({ type: 'setText', field: 'eventName', value: 'Friday Night Cards' }, { type: 'setWins', field: 'roundWins', side: 0, value: 7 }, { type: 'setWins', field: 'gameWins', side: 0, value: 1 });
  const save = async (label: string, value: string) => { const f = op.getByLabel(label); await f.fill(value); await f.press('Enter'); };
  await save('Caster 1 name', 'Marguerite Solano');
  await save('Caster 1 social handle (optional)', '@margosolano');
  await save('Caster 2 name', long[1]);
  await caster.locator('.cs-name span', { hasText: '@margosolano' }).waitFor();
  assert.equal(await caster.locator('.cs-name').count(), 1);
  for (const count of [1, 2] as const) {
    act({ type: 'casterCameras', count });
    await caster.locator('.cs-name').nth(count - 1).waitFor();
    if (count === 1) await caster.locator('.cs-name').nth(1).waitFor({ state: 'detached' });
    // Nothing but the names may lie on a camera, and no score of any kind may be on the page.
    for (const i of [0, 1].slice(0, count) as (0 | 1)[]) for (const b of await boxes(caster, '.cs-top, .cs .ov-logos')) assert.ok(!covers(b, casterCamera(i, count)));
    const text = await caster.locator('.cs').innerText();
    const allowed = ['Friday Night Cards', 'Marguerite Solano', '@margosolano', ...(count === 2 ? [long[1]] : []), 'Paused'];
    const rest = allowed.reduce((t, s) => t.replace(s, ''), text).replace(/\d+:\d\d/, '').trim();
    assert.equal(rest, '', `the caster page shows more than names, event and timer: ${rest}`);
    assert.equal(await caster.locator('.ov-score, .ov-pips, .ov-rounds, .ov-wins').count(), 0);
    await shot(caster, `caster-${count}.png`);
  }
  act({ type: 'show', part: 'eventName', on: false }, { type: 'timer', op: 'off' }, { type: 'show', part: 'logos', on: false }, { type: 'caster', index: 0, field: 'name', value: '' });
  await caster.locator('.cs-top, .ov-logos').first().waitFor({ state: 'detached' });
  await caster.locator('.cs-name').nth(1).waitFor({ state: 'detached' });
  assert.equal(await caster.locator('.cs-name').count(), 1);
  step('caster page: one and two cameras, names and handles, no score, and nothing left when all is off');

  const phone = await open('/control', 390, 844, true, standIn);
  await signIn(phone);
  await phone.locator('.game-select select').selectOption({ label: 'Disney Lorcana' });
  await phone.getByRole('button', { name: 'Switch game' }).click(); // there is a game win
  await phone.locator('.control[data-game=lorcana]').waitFor();
  assert.ok(!await phone.locator('.tabs').isVisible());
  for (const name of ['Match', 'Stream']) {
    await view(phone, name);
    for (const width of [390, 320]) {
      await phone.setViewportSize({ width, height: 844 });
      await phone.waitForTimeout(100);
      const bad = await phone.evaluate(() => {
        const out: string[] = document.documentElement.scrollWidth > innerWidth ? [`page is ${document.documentElement.scrollWidth}px wide`] : [];
        for (const e of document.querySelectorAll('.bar button, .bar a, .cols button, .cols select, .cols .picks label, .cols .switch, .cols .btn')) {
          const r = e.getBoundingClientRect();
          if (r.width && (r.width < 43.9 || r.height < 43.9)) out.push(`${e.textContent} is ${Math.round(r.width)}x${Math.round(r.height)}`);
        }
        return out;
      });
      assert.deepEqual(bad, [], `${name} at ${width}px`);
      if (width === 390) await phone.screenshot({ path: join(shots, `phone-control-${name.toLowerCase()}.png`), fullPage: true });
    }
    await phone.setViewportSize({ width: 390, height: 844 });
  }
  step('operator on a phone: games in a list, both views fit, and every target is large enough');

  assert.deepEqual(errors, []);
  step('no JavaScript errors');
} finally {
  socket.close();
  await kit.close();
}
