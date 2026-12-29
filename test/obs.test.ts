import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket as WsClient } from 'ws';
import { MAC, PASSWORD, WINDOWS, fakeObs } from './fake-obs.ts';
import { createApp } from '../server/app.ts';
import { ObsError, SOURCES, connect, obsTarget } from '../server/obs.ts';
import { setup } from '../scripts/obs-setup.ts';
import type { Action } from '../shared/game.ts';
import { MULTI_SCENE, SCENES, type ObsStatus } from '../shared/scenes.ts';

const PIN = '123456';
const root = join(import.meta.dirname, '..');
const [MATCH, CASTER, WAITING, METAGAME, BRACKET] = [SCENES.match.obs, SCENES.caster.obs, SCENES.waiting.obs, SCENES.metagame.obs, SCENES.bracket.obs];
type Fake = Awaited<ReturnType<typeof fakeObs>>;

/** Scenes as the released version makes them. */
function released(obs: Fake) {
  const [W, H] = [1366, 768];
  const full = { boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsWidth: W, boundsHeight: H };
  const table = { boundsType: 'OBS_BOUNDS_SCALE_OUTER', boundsWidth: W * 0.75, boundsHeight: H * 0.75, cropToBounds: true };
  obs.inputs.set(SOURCES.backdrop, { kind: 'color_source_v3', settings: { color: 0xff1c1714 } });
  obs.inputs.set(SOURCES.camera, { kind: 'dshow_input', settings: { video_device_id: 'ft' } });
  obs.inputs.set(SOURCES.overlay, { kind: 'browser_source', settings: { url: 'http://localhost:0/overlay' } });
  obs.inputs.set(SOURCES.waiting, { kind: 'browser_source', settings: { url: 'http://localhost:0/waiting' } });
  for (const [scene, camera] of [[MATCH, table], [MULTI_SCENE, { ...table, positionY: H * (237 / 1080), boundsHeight: H * (594 / 1080) }]] as const) {
    obs.scenes.set(scene, []);
    obs.add(scene, SOURCES.backdrop, true, full); obs.add(scene, SOURCES.camera, true, camera); obs.add(scene, SOURCES.overlay, true, full);
  }
  obs.scenes.set(WAITING, []);
  obs.add(WAITING, SOURCES.backdrop, true, full); obs.add(WAITING, SOURCES.waiting, true, full);
}

const wait = async (what: string, check: () => unknown) => {
  for (const end = Date.now() + 4000; Date.now() < end; await new Promise((r) => setTimeout(r, 15))) if (await check()) return;
  throw new Error(`did not happen: ${what}`);
};

/** The app with a fake OBS. Everything it answers or logs is kept, to check that the password is never in it. */
async function start(t: TestContext, obs: { url: string } | null, password = PASSWORD, obsPageMs = 60_000) {
  const dir = mkdtempSync(join(tmpdir(), 'overlay-obs-'));
  const said: string[] = [];
  for (const level of ['log', 'warn', 'error'] as const) t.mock.method(console, level, (...a: unknown[]) => { said.push(a.map(String).join(' ')); });
  const { app, store } = await createApp({ dataDir: dir, pin: PIN, port: 0, obs: obs && (() => ({ url: obs.url, password })), obsRetryMs: 30, obsPageMs });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const host = `127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  const ws = new WebSocket(`ws://${host}/ws`);
  const pushed: ObsStatus[] = [];
  ws.onmessage = (e) => { said.push(e.data); const m = JSON.parse(e.data); if (m.type === 'obs') pushed.push(m.status); };
  await new Promise((r) => { ws.onopen = r; });
  ws.send(JSON.stringify({ type: 'auth', pin: PIN }));
  await wait('status after sign-in', () => pushed.length);
  t.after(async () => {
    ws.close(); await app.close();
    said.push(readFileSync(join(dir, 'state.json'), { encoding: 'utf8', flag: 'a+' }), readFileSync(join(dir, 'obs.json'), { encoding: 'utf8', flag: 'a+' }));
    rmSync(dir, { recursive: true, force: true });
    assert.ok(!said.join('\n').includes(PASSWORD), 'the OBS password was in an answer, a log or a saved file');
  });
  const api = async (path: string, body?: unknown, pin: string | null = PIN) => {
    const res = await fetch(`http://${host}/api/obs${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { ...(pin && { 'x-pin': pin }), ...(body !== undefined && { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    said.push(text);
    return { code: res.status, body: JSON.parse(text) };
  };
  const send = (moved: string) => api('/send', { moved });
  const act = (action: Action) => store.dispatch(action);
  const last = () => pushed.at(-1)!;
  return { dir, host, store, api, send, act, pushed, last, online: () => wait('connected', () => last().connected) };
}
const LAYERS = [SOURCES.background, SOURCES.camera, SOURCES.overlay];

test('an empty OBS on Windows: one Send makes every scene, a second one changes nothing', async (t) => {
  const obs = await fakeObs(t);
  obs.inputs.set('My mic', { kind: 'wasapi', settings: {} });
  const app = await start(t, obs);
  await app.online();
  assert.equal(app.last().unsent.filter((l) => /^Scene/.test(l)).length, 6);
  const first = await app.send('ask');
  assert.deepEqual([first.code, first.body.unsent, first.body.needsBrowserSource, first.body.busy], [200, [], false, false]);
  assert.deepEqual([...obs.scenes.keys()], ['Scene', MATCH, MULTI_SCENE, CASTER, WAITING, METAGAME, BRACKET]);
  assert.deepEqual([MATCH, MULTI_SCENE, CASTER, WAITING, METAGAME, BRACKET].map(obs.names), [LAYERS, LAYERS, [SOURCES.casterBackground, SOURCES.caster], [SOURCES.waiting], [SOURCES.metagame], [SOURCES.bracket]]);
  assert.deepEqual([SOURCES.background, SOURCES.overlay, SOURCES.casterBackground, SOURCES.caster, SOURCES.waiting, SOURCES.metagame, SOURCES.bracket].map((n) => obs.inputs.get(n)!.settings.url.replace('http://localhost:0', '')), ['/background/match', '/overlay', '/background/caster', '/caster', '/waiting', '/metagame', '/bracket']);
  assert.deepEqual([obs.place(MATCH, SOURCES.camera), obs.place(MULTI_SCENE, SOURCES.camera)], [[0, 1440, 0, 810], [0, 1440, 237, 594]]);
  assert.ok([...obs.scenes.values()].flat().every((i) => i.sceneItemEnabled));
  assert.deepEqual(first.body.cameras, [{ id: 'c920', name: 'Logitech C920' }, { id: 'ft', name: 'FaceTime' }]);

  const before = obs.changes.length;
  assert.equal((await app.send('ask')).code, 200);
  assert.equal(obs.changes.length, before);
  assert.deepEqual(obs.changes.filter(({ d }) => ![d.sceneName, d.inputName].some((n) => n?.startsWith('TCG'))), [], 'only its own scenes and sources');
  assert.ok(!obs.changes.some((c) => /Remove|Stream|Record/.test(c.type)));
  assert.deepEqual([obs.scenes.get('Scene'), obs.fake.live], [[], 'Scene']);
});

test('an empty OBS on a Mac: the first Browser source is asked for, then Send finishes', async (t) => {
  const obs = await fakeObs(t, MAC);
  const app = await start(t, obs);
  await app.online();
  const first = await app.send('ask');
  assert.deepEqual([first.code, first.body.needsBrowserSource], [200, true]);
  assert.match(first.body.unsent.join(), /first Browser source/);
  assert.ok(![...obs.inputs.values()].some((i) => i.kind === 'browser_source'));
  obs.inputs.set(SOURCES.overlay, { kind: 'browser_source', settings: { url: 'https://obsproject.com/browser-source' } });
  obs.add(MATCH, SOURCES.overlay);
  obs.scenes.get(MATCH)!.reverse(); // below the camera
  obs.event('InputCreated', { inputName: SOURCES.overlay });
  await wait('the page notices the new source', () => !app.last().needsBrowserSource);
  const second = await app.send('ask');
  assert.deepEqual([second.code, second.body.unsent], [200, []]);
  assert.deepEqual([MATCH, MULTI_SCENE, CASTER, WAITING, METAGAME, BRACKET].map(obs.names), [LAYERS, LAYERS, [SOURCES.casterBackground, SOURCES.caster], [SOURCES.waiting], [SOURCES.metagame], [SOURCES.bracket]]);
  assert.deepEqual([obs.inputs.get(SOURCES.overlay)!.settings.width, obs.place(MATCH, SOURCES.overlay)], [1920, [0, 1920, 0, 1080]]);
});

test('a Browser source that kept its name becomes the overlay, but one with a page of the user does not', async (t) => {
  for (const [settings, left] of [[{}, false], [{ url: 'https://obsproject.com/browser-source' }, false], [{ url: 'https://alerts.example/' }, true], [{ url: 'https://obsproject.com.evil.example/' }, true], [{ is_local_file: true, local_file: '/shop/scores.html' }, true]] as const) {
    const obs = await fakeObs(t, MAC);
    const app = await start(t, obs);
    await app.online();
    await app.send('ask');
    obs.inputs.set('Browser', { kind: 'browser_source', settings: { ...settings } });
    obs.add(MATCH, 'Browser');
    obs.event('InputCreated', { inputName: 'Browser' });
    await wait('the page notices the new source', () => !app.last().needsBrowserSource);
    const r = await app.send('ask');
    assert.deepEqual([r.code, r.body.unsent, obs.inputs.has('Browser')], [200, [], left]);
    assert.deepEqual(obs.names(MATCH).filter((n) => n !== 'Browser'), LAYERS);
  }
});

test('scenes of the released version are upgraded: no duplicates, same camera, background above the backdrop', async (t) => {
  const obs = await fakeObs(t);
  released(obs);
  obs.add(MATCH, 'Shop logo');
  const app = await start(t, obs);
  await app.online();
  assert.equal(app.last().chosen.table, 'ft');
  const r = await app.send('ask');
  assert.deepEqual([r.code, r.body.unsent, r.body.chosen.table], [200, [], 'ft']);
  assert.deepEqual(obs.names(MATCH), [SOURCES.backdrop, ...LAYERS, 'Shop logo']);
  assert.deepEqual(obs.names(MULTI_SCENE), [SOURCES.backdrop, ...LAYERS]);
  assert.deepEqual(obs.names(WAITING), [SOURCES.backdrop, SOURCES.waiting]);
  assert.deepEqual([METAGAME, BRACKET].map((s) => [obs.names(s), obs.place(s, obs.names(s)[0])]), [[[SOURCES.metagame], [0, 1920, 0, 1080]], [[SOURCES.bracket], [0, 1920, 0, 1080]]]);
  assert.equal(obs.inputs.get(SOURCES.camera)!.settings.video_device_id, 'ft');
  assert.ok(!obs.changes.some((c) => c.type === 'SetInputSettings'), 'the camera is not restarted');
});

test('a source inside a group of the user is left alone', async (t) => {
  const obs = await fakeObs(t);
  const app = await start(t, obs);
  await app.online();
  await app.send('ask');
  obs.scenes.set('My group', [obs.item(MATCH, SOURCES.camera)]);
  obs.scenes.set(MATCH, obs.scenes.get(MATCH)!.filter((i) => i.sourceName !== SOURCES.camera));
  obs.add(MATCH, 'My group'); Object.assign(obs.item(MATCH, 'My group'), { isGroup: true });
  const before = obs.changes.length;
  assert.equal((await app.send('ask')).code, 200);
  assert.equal(obs.changes.length, before);
});

test('moved by hand: ask, keep and replace', async (t) => {
  const obs = await fakeObs(t);
  const app = await start(t, obs);
  await app.online();
  await app.send('ask');
  const camera = obs.item(MATCH, SOURCES.camera).sceneItemTransform;
  camera.positionX += 0.4; // OBS rounds
  assert.deepEqual((await app.api('')).body.unsent, []);
  camera.positionX = 100; camera.cropLeft = 30;
  app.act({ type: 'pickLayout', layout: 'sides' });
  const before = obs.changes.length;
  const asked = await app.send('ask');
  assert.deepEqual([asked.code, asked.body], [409, { moved: [`"${SOURCES.camera}" in "${MATCH}"`] }]);
  assert.deepEqual([obs.changes.length, app.store.state.scenes.layout], [before, 'right'], 'asking changes nothing');

  const kept = await app.send('keep');
  assert.deepEqual([kept.code, kept.body.unsent, app.store.state.scenes.layout], [200, [], 'sides']);
  assert.deepEqual([camera.positionX, camera.cropLeft], [100, 30]);
  assert.deepEqual(obs.place(MULTI_SCENE, SOURCES.camera), [320, 1280, 180, 720]);
  assert.equal((await app.send('ask')).code, 200, 'the same question is not asked twice');

  app.act({ type: 'pickLayout', layout: 'full' });
  assert.equal((await app.send('ask')).code, 409, 'a new layout asks again');
  assert.equal((await app.send('replace')).code, 200);
  assert.deepEqual([obs.place(MATCH, SOURCES.camera), camera.cropLeft], [[0, 1920, 0, 1080], 0]);
  assert.equal((await app.api('/send', { moved: 'maybe' })).code, 400);
});

test('a failure halfway names the step and leaves the old layout; the next Send finishes', async (t) => {
  const obs = await fakeObs(t);
  const app = await start(t, obs);
  await app.online();
  await app.send('ask');
  app.act({ type: 'pickLayout', layout: 'sides' });
  obs.fake.fail = (type, d) => type === 'SetSceneItemTransform' && d.sceneName === MULTI_SCENE;
  const r = await app.send('ask');
  assert.equal(r.code, 502);
  assert.match(r.body.error, /Could not move "TCG Table Camera" in "TCG Match \(3-4 players\)".*refused by the test.*keeps its old layout/);
  assert.equal(app.store.state.scenes.layout, 'right');
  assert.deepEqual(obs.place(MATCH, SOURCES.camera), [0, 1440, 0, 810], 'the camera that did move goes back');
  assert.deepEqual([app.last().busy, app.last().unsent], [false, ['Layout: Two sides']]);
  obs.fake.fail = () => false;
  assert.deepEqual((await app.send('ask')).body.unsent, []);
  assert.deepEqual([app.store.state.scenes.layout, obs.place(MATCH, SOURCES.camera)], ['sides', [320, 1280, 180, 720]]);
});

test('a source that was added but not finished is finished by the next Send', async (t) => {
  const obs = await fakeObs(t);
  released(obs);
  const app = await start(t, obs);
  await app.online();
  obs.fake.fail = (type) => type === 'SetSceneItemIndex';
  assert.equal((await app.send('ask')).code, 502);
  assert.equal(obs.item(MATCH, SOURCES.background).sceneItemEnabled, false, 'it does not cover the table');
  obs.fake.fail = () => false;
  assert.deepEqual((await app.send('ask')).body.unsent, []);
  assert.deepEqual(obs.names(MATCH), [SOURCES.backdrop, ...LAYERS]);
  assert.equal(obs.item(MATCH, SOURCES.background).sceneItemEnabled, true);
});

test('layout changes: Send moves camera and overlay together; card, logos and Undo move the camera by themselves', async (t) => {
  const obs = await fakeObs(t);
  const app = await start(t, obs);
  await app.online();
  await app.send('ask');
  app.act({ type: 'pickLayout', layout: 'full' });
  await wait('unsent layout', () => app.last().unsent.includes('Layout: Full camera'));
  assert.deepEqual(obs.place(MATCH, SOURCES.camera), [0, 1440, 0, 810]);
  await app.send('ask');
  assert.deepEqual([app.store.state.scenes.layout, obs.place(MATCH, SOURCES.camera), obs.place(MULTI_SCENE, SOURCES.camera)], ['full', [0, 1920, 0, 1080], [0, 1440, 237, 594]]);
  app.store.undo();
  await wait('camera back', () => obs.place(MATCH, SOURCES.camera)[1] === 1440);

  app.act({ type: 'show', part: 'card', on: false });
  app.act({ type: 'show', part: 'logos', on: false });
  await wait('camera in the middle', () => obs.place(MATCH, SOURCES.camera)[0] === 240 && obs.place(MULTI_SCENE, SOURCES.camera)[0] === 240);

  obs.item(MATCH, SOURCES.camera).sceneItemTransform.positionX = 77;
  app.act({ type: 'show', part: 'card', on: true });
  await wait('listed instead of moved', () => app.last().unsent.some((l) => /TCG Table Camera" in "TCG Match" was moved by hand/.test(l)));
  await wait('the other camera back', () => obs.place(MULTI_SCENE, SOURCES.camera)[0] === 0);
  await settled(app);
  assert.equal(obs.item(MATCH, SOURCES.camera).sceneItemTransform.positionX, 77);
});

test('switching scenes, also when the number of players changes', async (t) => {
  const obs = await fakeObs(t);
  const app = await start(t, obs);
  await app.online();
  const early = await app.api('/scene', { scene: 'caster' });
  assert.deepEqual([early.code, /Press Send to OBS first/.test(early.body.error)], [502, true]);
  await app.send('ask');
  assert.deepEqual([(await app.api('/scene', { scene: 'caster' })).body.scene, obs.fake.live], ['caster', CASTER]);
  assert.deepEqual([(await app.api('/scene', { scene: 'match' })).body.scene, obs.fake.live], ['match', MATCH]);
  app.act({ type: 'setGame', game: 'mtg' });
  app.act({ type: 'setFormat', format: 'commander' });
  app.act({ type: 'setNumber', field: 'players', value: 4 });
  await wait('scene for 3-4 players', () => obs.fake.live === MULTI_SCENE);
  await app.api('/scene', { scene: 'waiting' });
  assert.deepEqual([(await app.api('/scene', { scene: 'match' })).body.scene, obs.fake.live], ['match', MULTI_SCENE]);
  obs.fake.live = 'Scene';
  obs.event('CurrentProgramSceneChanged', { sceneName: 'Scene' });
  await wait('the user switched in OBS', () => app.last().scene === null);
  for (const scene of ['constructor', 'TCG Match', 5]) assert.equal((await app.api('/scene', { scene })).code, 400);
});

test('caster cameras: one or two, shared with the table, and off again', async (t) => {
  const obs = await fakeObs(t);
  const app = await start(t, obs);
  await app.online();
  await app.send('ask');
  const choose = (table: unknown, caster1: unknown, caster2: unknown) => app.api('/cameras', { table, caster1, caster2 });
  const picked = await choose('c920', 'ft', null);
  assert.deepEqual([picked.code, picked.body.chosen], [200, { table: 'c920', caster1: 'ft', caster2: null, player1: null, player2: null }]);
  assert.ok(picked.body.unsent.includes('Table Camera: Logitech C920') && picked.body.unsent.includes('Caster Camera 1: FaceTime'));
  assert.deepEqual((await app.send('ask')).body.unsent, []);
  assert.deepEqual(obs.names(CASTER), [SOURCES.casterBackground, SOURCES.caster1, SOURCES.caster]);
  assert.deepEqual([obs.inputs.get(SOURCES.camera)!.settings.video_device_id, obs.inputs.get(SOURCES.caster1)!.settings.video_device_id, obs.place(CASTER, SOURCES.caster1)], ['c920', 'ft', [256, 1408, 144, 792]]);

  await choose('c920', 'ft', 'c920');
  assert.equal(app.store.state.scenes.casterCameras, 1, 'the caster page waits for Send');
  assert.deepEqual((await app.send('ask')).body.unsent, []);
  assert.equal(app.store.state.scenes.casterCameras, 2);
  assert.ok(!obs.inputs.has(SOURCES.caster2), 'one camera is never opened by two sources');
  assert.deepEqual([obs.place(CASTER, SOURCES.caster1), obs.place(CASTER, SOURCES.camera)], [[48, 888, 207, 666], [984, 888, 207, 666]]);

  await choose('ft', null, null);
  assert.deepEqual((await app.send('ask')).body.unsent, []);
  assert.deepEqual([app.store.state.scenes.casterCameras, obs.item(CASTER, SOURCES.caster1).sceneItemEnabled, obs.item(CASTER, SOURCES.camera).sceneItemEnabled], [1, false, false]);
  assert.deepEqual([obs.inputs.get(SOURCES.camera)!.settings.video_device_id, obs.inputs.get(SOURCES.caster1)!.settings.video_device_id], ['ft', '']);
  for (const bad of [['c920', 'ft', 'ft'], ['c920', 'nope', null], [5, null, null], [undefined, null, null]]) assert.equal((await choose(bad[0], bad[1], bad[2])).code, 400);
  assert.equal((await choose('gone', null, null)).code, 400);
});

test('two operators press Send at the same time: every scene is made once', async (t) => {
  const obs = await fakeObs(t);
  const app = await start(t, obs);
  await app.online();
  const both = await Promise.all([app.send('ask'), app.send('ask')]);
  assert.deepEqual(both.map((r) => [r.code, r.body.unsent]), [[200, []], [200, []]]);
  assert.deepEqual([obs.names(MATCH), obs.changes.filter((c) => c.type === 'CreateScene').length], [LAYERS, 6]);
  assert.ok(app.pushed.some((s) => s.busy) && !app.last().busy);
});

test('no PIN: nothing is told and nothing happens', async (t) => {
  const obs = await fakeObs(t);
  const app = await start(t, obs);
  await app.online();
  const guest = new WebSocket(`ws://${app.host}/ws`);
  const heard: any[] = [];
  guest.onmessage = (e) => heard.push(JSON.parse(e.data));
  await wait('state', () => heard.length);
  for (const [path, body] of [['', undefined], ['/cameras', { table: null, caster1: null, caster2: null }], ['/send', { moved: 'ask' }], ['/scene', { scene: 'match' }]] as const)
    assert.deepEqual([(await app.api(path, body, null)).code, obs.changes.length], [401, 0], path);
  await app.send('ask');
  assert.ok(!heard.some((m) => m.type === 'obs'));
  guest.close();
});

test('OBS closed, opened later, closed again: choices are kept and listed', async (t) => {
  const first = await fakeObs(t);
  const app = await start(t, first);
  await app.online();
  await app.send('ask');
  first.close();
  await wait('closed', () => !app.last().connected);
  assert.match(app.last().problem!, /Open OBS/);
  assert.equal((await app.send('ask')).code, 503);
  assert.equal((await app.api('/scene', { scene: 'match' })).code, 503);
  app.act({ type: 'show', part: 'card', on: false });
  app.act({ type: 'show', part: 'logos', on: false });
  await wait('the camera place is listed', () => app.last().unsent.includes(`Place of "${SOURCES.camera}" in "${MATCH}"`));
  assert.deepEqual((await app.api('/cameras', { table: 'c920', caster1: 'ft', caster2: null })).body.chosen, { table: 'c920', caster1: 'ft', caster2: null, player1: null, player2: null });
  const later = await fakeObs(t, WINDOWS, first.port);
  await app.online();
  assert.deepEqual((await app.send('ask')).body.unsent, []);
  assert.deepEqual([later.place(MATCH, SOURCES.camera)[0], later.inputs.get(SOURCES.camera)!.settings.video_device_id], [240, 'c920']);
});

test('a wrong password is explained, and a new one is picked up without a restart', async (t) => {
  const obs = await fakeObs(t);
  obs.fake.password = 'changed in OBS';
  const app = await start(t, obs);
  await wait('refused', () => /refused the password/.test(app.last().problem ?? ''));
  obs.fake.password = PASSWORD;
  await app.online();
  await assert.rejects(connect(obs.url, 'wrong'), /refused the password/);
  await assert.rejects(connect('ws://127.0.0.1:9', ''), (e) => e instanceof ObsError && /Enable WebSocket server/.test(e.message));
});

test('OBS_PORT=0 is off: no connection is ever tried', async (t) => {
  assert.equal(obsTarget({ OBS_PORT: '0' }), null);
  assert.equal(obsTarget({ OBS_PORT: '' }), null);
  assert.equal(obsTarget({ OBS_PORT: '5', OBS_PASSWORD: 'x' })!().url, 'ws://127.0.0.1:5');
  const Real = globalThis.WebSocket;
  const tried: string[] = [];
  globalThis.WebSocket = class extends Real { constructor(url: string | URL) { super(url); tried.push(String(url)); } } as typeof WebSocket;
  t.after(() => { globalThis.WebSocket = Real; });
  const app = await start(t, obsTarget({ OBS_PORT: '0' }) as null);
  assert.equal((await app.api('')).body.connected, false);
  assert.equal((await app.send('ask')).code, 503);
  assert.equal((await app.api('/cameras', { table: null, caster1: 'a', caster2: 'b' })).code, 200);
  assert.equal(app.store.state.scenes.casterCameras, 2);
  await new Promise((r) => setTimeout(r, 150));
  assert.deepEqual(tried, [`ws://${app.host}/ws`], 'only the test itself connected');
  assert.match(app.last().problem!, /turned off/);
});

test('"Connect OBS" builds the same scenes, keeps what was moved, and the web page knows its camera', async (t) => {
  const obs = await fakeObs(t, MAC);
  const dir = mkdtempSync(join(tmpdir(), 'overlay-obs-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { call, close } = await connect(obs.url, PASSWORD);
  t.after(close);
  const options = { base: 'http://localhost:3000', dir };
  assert.equal((await setup(call, options)).byHand, true);
  obs.inputs.set(SOURCES.overlay, { kind: 'browser_source', settings: { url: 'https://obsproject.com/browser-source' } });
  obs.add(MATCH, SOURCES.overlay);
  const done = await setup(call, options);
  assert.deepEqual([done.byHand, done.cameras, done.chosen], [false, ['Logitech C920', 'FaceTime'], null]);
  assert.deepEqual(obs.names(MATCH), LAYERS);
  obs.item(MATCH, SOURCES.camera).sceneItemTransform.positionX = 55;
  const second = await setup(call, { ...options, camera: 'logitech' });
  assert.deepEqual([second.added, second.chosen, obs.item(MATCH, SOURCES.camera).sceneItemTransform.positionX], [[], 'Logitech C920', 55]);
  assert.deepEqual([obs.inputs.get(SOURCES.camera)!.settings.device, obs.inputs.get(SOURCES.camera)!.settings.device_name], ['c920', 'Logitech C920']);
  assert.equal(JSON.parse(readFileSync(join(dir, 'obs.json'), 'utf8')).chosen.table, 'c920');
  await assert.rejects(setup(call, { ...options, camera: 'gopro' }), /No camera matches/);
});

test('the real server and the real "Connect OBS" command follow OBS_PORT', async (t) => {
  const obs = await fakeObs(t);
  const dir = mkdtempSync(join(tmpdir(), 'overlay-obs-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const port = await new Promise<number>((r) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as AddressInfo; s.close(() => r(port)); }); });
  const run = (script: string, args: string[], obsPort: number) => {
    const p = spawn(process.execPath, [join(root, script), ...args], { env: { ...process.env, PORT: String(port), OVERLAY_DATA: dir, OVERLAY_PIN: PIN, OBS_PORT: String(obsPort), OBS_PASSWORD: PASSWORD } });
    let out = '';
    for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { out += d; });
    return { p, out: () => out, end: new Promise<number | null>((r) => p.on('exit', r)) };
  };
  const off = run('scripts/obs-setup.ts', [], 0);
  assert.equal(await off.end, 1);
  assert.deepEqual([/turned off/.test(off.out()), obs.fake.connections], [true, 0]);
  const file = run('scripts/obs-setup.ts', ['--camera', 'Logitech'], obs.port);
  assert.equal(await file.end, 0, file.out());
  assert.match(file.out(), /Table camera: Logitech C920/);

  const server = run('server/index.ts', [], obs.port);
  t.after(() => server.p.kill());
  const status = () => fetch(`http://localhost:${port}/api/obs`, { headers: { 'x-pin': PIN } }).then((r) => r.json() as Promise<ObsStatus>, () => null);
  await wait('the server is connected', async () => (await status())?.connected);
  assert.deepEqual([(await status())!.unsent, (await status())!.chosen.table], [[], 'c920']);
  assert.ok(!(file.out() + server.out()).includes(PASSWORD));
});

const fourPlayers = (app: Awaited<ReturnType<typeof start>>) => { app.act({ type: 'setGame', game: 'mtg' }); app.act({ type: 'setFormat', format: 'commander' }); app.act({ type: 'setNumber', field: 'players', value: 4 }); };
const hideColumn = (app: Awaited<ReturnType<typeof start>>) => { app.act({ type: 'show', part: 'card', on: false }); app.act({ type: 'show', part: 'logos', on: false }); };
/** Long enough for everything that a change of state starts. */
const settled = async (app: Awaited<ReturnType<typeof start>>) => { await app.api(''); await app.api(''); };

test('an update alone changes nothing in OBS: no scene switch and no camera move before the first Send', async (t) => {
  const obs = await fakeObs(t);
  released(obs);
  obs.fake.live = MATCH;
  const app = await start(t, obs);
  await app.online();
  fourPlayers(app);
  hideColumn(app);
  await settled(app);
  assert.deepEqual([obs.changes, obs.fake.live], [[], MATCH]);
});

test('an overlay placed by hand is asked about, also when its address has another port', async (t) => {
  const obs = await fakeObs(t);
  released(obs);
  Object.assign(obs.inputs.get(SOURCES.overlay)!.settings, { url: 'http://localhost:3001/overlay', fps: 60 });
  Object.assign(obs.item(MATCH, SOURCES.overlay).sceneItemTransform, { positionX: 200, boundsWidth: 900 });
  const app = await start(t, obs);
  await app.online();
  const asked = await app.send('ask');
  assert.deepEqual([asked.code, asked.body.moved, obs.changes], [409, [`"${SOURCES.overlay}" in "${MATCH}"`], []]);
  assert.equal((await app.send('keep')).code, 200);
  assert.deepEqual([obs.item(MATCH, SOURCES.overlay).sceneItemTransform.positionX, obs.inputs.get(SOURCES.overlay)!.settings.fps, obs.inputs.get(SOURCES.overlay)!.settings.url], [200, 60, 'http://localhost:0/overlay']);
});

test('a layout that another operator picks during a Send waits for its own Send', async (t) => {
  const obs = await fakeObs(t);
  const app = await start(t, obs);
  await app.online();
  await app.send('ask');
  app.act({ type: 'pickLayout', layout: 'sides' });
  obs.fake.fail = (type) => { if (type === 'SetSceneItemTransform') app.act({ type: 'pickLayout', layout: 'full' }); return false; };
  const sent = await app.send('ask');
  await settled(app);
  assert.deepEqual([app.store.state.scenes.layout, app.store.state.scenes.nextLayout, obs.place(MATCH, SOURCES.camera)], ['sides', 'full', [320, 1280, 180, 720]]);
  assert.ok(sent.body.unsent.includes('Layout: Full camera'));
});

test('the live scene stays when someone picked it in OBS', async (t) => {
  const obs = await fakeObs(t);
  const app = await start(t, obs);
  await app.online();
  await app.send('ask');
  fourPlayers(app);
  await settled(app);
  const goTo = (sceneName: string) => { obs.fake.live = sceneName; obs.event('CurrentProgramSceneChanged', { sceneName }); };
  goTo(MATCH);
  hideColumn(app);
  await settled(app);
  assert.equal(obs.fake.live, MATCH);
  // Left the match while a Send was running.
  app.act({ type: 'pickLayout', layout: 'sides' });
  obs.fake.fail = (type) => { if (type === 'SetSceneItemTransform') goTo('Scene'); return false; };
  assert.equal((await app.send('ask')).code, 200);
  assert.equal(obs.fake.live, 'Scene');
});

test('another scene collection during a Send: the rest of the Send is called off', async (t) => {
  const obs = await fakeObs(t);
  const app = await start(t, obs);
  await app.online();
  await app.send('ask');
  app.act({ type: 'pickLayout', layout: 'sides' });
  let changes = -1;
  obs.fake.fail = (type) => {
    if (type === 'SetSceneItemTransform' && changes < 0) { obs.event('CurrentSceneCollectionChanging'); obs.fake.fail = () => true; changes = obs.changes.length; return true; }
    return false;
  };
  const r = await app.send('ask');
  assert.ok(r.code >= 500);
  assert.deepEqual([app.store.state.scenes.layout, obs.changes.length], ['right', changes]);
  obs.fake.fail = () => false;
  obs.event('CurrentSceneCollectionChanged');
  assert.equal((await app.send('ask')).code, 200);
  assert.equal(app.store.state.scenes.layout, 'sides');
});

test('obs.json: a damaged part is ignored, and a file that cannot be written does not split overlay and camera', async (t) => {
  const obs = await fakeObs(t);
  const app = await start(t, obs);
  await app.online();
  await app.send('ask');
  const file = join(app.dir, 'obs.json');
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  saved.placed[`${MATCH} > ${SOURCES.camera}`].kept = {};
  writeFileSync(file, JSON.stringify(saved));
  obs.item(MATCH, SOURCES.camera).sceneItemTransform.positionX = 99;
  assert.equal((await app.send('ask')).code, 409);
  assert.equal((await app.send('replace')).code, 200);

  mkdirSync(`${file}.tmp`);
  app.act({ type: 'pickLayout', layout: 'sides' });
  assert.equal((await app.send('ask')).code, 200);
  assert.deepEqual([app.store.state.scenes.layout, obs.place(MATCH, SOURCES.camera)[0]], ['sides', 320]);
  app.store.undo();
  await wait('camera back with the overlay', () => app.store.state.scenes.layout === 'right' && obs.place(MATCH, SOURCES.camera)[0] === 0);
});

test('one Send is one Undo step, and a caster camera hidden by hand stays hidden until the next Send', async (t) => {
  const obs = await fakeObs(t);
  const app = await start(t, obs);
  await app.online();
  await app.send('ask');
  await app.api('/cameras', { table: 'c920', caster1: 'ft', caster2: 'c920' });
  app.act({ type: 'pickLayout', layout: 'sides' });
  await app.send('ask');
  await settled(app);
  obs.item(CASTER, SOURCES.caster1).sceneItemEnabled = false;
  hideColumn(app);
  await settled(app);
  assert.equal(obs.item(CASTER, SOURCES.caster1).sceneItemEnabled, false);
  app.store.undo(); app.store.undo();
  assert.deepEqual([app.store.state.scenes.layout, app.store.state.scenes.casterCameras], ['sides', 2]);
  app.store.undo();
  assert.deepEqual([app.store.state.scenes.layout, app.store.state.scenes.casterCameras], ['right', 1]);
});

test('a scene picked in OBS while the server reads OBS is not forgotten', async (t) => {
  const obs = await fakeObs(t);
  const app = await start(t, obs);
  await app.online();
  await app.send('ask');
  let moved = false;
  obs.fake.fail = (type) => {
    // Right after the scene list was answered, so what the server just read is already old.
    if (type === 'GetSceneItemList' && !moved) { moved = true; obs.fake.live = 'Scene'; obs.event('CurrentProgramSceneChanged', { sceneName: 'Scene' }); }
    return false;
  };
  await app.api('/scene', { scene: 'caster' });
  await settled(app);
  assert.deepEqual([moved, app.last().scene], [true, null]);
});

test('Try again answers with the connection it just made', async (t) => {
  const obs = await fakeObs(t);
  obs.fake.password = 'another one';
  const app = await start(t, obs);
  await wait('the password is refused', () => /password/.test(app.last().problem ?? ''));
  obs.fake.password = PASSWORD;
  const answer = await app.api('');
  assert.deepEqual([answer.body.connected, answer.body.problem], [true, null]);
});

test('OBS that was open before the server: pages that are not connected are loaded again, the others are left alone', async (t) => {
  const obs = await fakeObs(t);
  const app = await start(t, obs, PASSWORD, 150);
  await app.online();
  await app.send('ask');
  obs.fake.live = CASTER;
  /** A page in OBS, or in a browser on the same laptop. */
  const page = async (path: string, agent: string) => { const ws = new WsClient(`ws://${app.host}/ws?page=${encodeURIComponent(path)}`, { headers: { 'user-agent': agent } }); t.after(() => ws.terminate()); await new Promise((r) => ws.once('message', r)); };
  await Promise.all([page('/background/match', 'Chrome/150 OBS/33.0.3'), page('/caster', 'Chrome/150 OBS/33.0.3'), page('/overlay', 'Chrome/150')]);
  obs.fake.reloaded.length = 0;
  await app.send('ask');
  await wait('the lost pages are loaded again', () => obs.fake.reloaded.length >= 2);
  await new Promise((r) => setTimeout(r, 400));
  // The waiting, metagame and top cut pages are off the screen: OBS loads those itself.
  assert.deepEqual([...new Set(obs.fake.reloaded)].sort(), [SOURCES.casterBackground, SOURCES.overlay]);
});

test('player cameras: placed with Send, taken away with another layout, and shared with a caster', async (t) => {
  const obs = await fakeObs(t);
  const app = await start(t, obs);
  await app.online();
  await app.send('ask');
  const choose = (table: string | null, player1: string | null, player2: string | null, caster1: string | null = null) => app.api('/cameras', { table, caster1, caster2: null, player1, player2 });
  const device = (source: string) => obs.inputs.get(source)?.settings.video_device_id;
  assert.deepEqual([(await choose('c920', 'c920', null)).code, (await choose('c920', 'ft', 'ft')).code], [400, 400], 'one camera has one place in the scene');
  assert.equal((await choose('c920', 'ft', null)).code, 200);
  await app.send('ask');
  assert.deepEqual(obs.names(MATCH), LAYERS, 'the other layouts have no player cameras');

  app.act({ type: 'pickLayout', layout: 'faces' });
  await wait('unsent', () => app.last().unsent.includes('Layout: Player cameras'));
  assert.deepEqual([(await app.send('ask')).code, app.store.state.scenes.layout, app.last().unsent], [200, 'faces', []]);
  assert.deepEqual(obs.names(MATCH), [SOURCES.background, SOURCES.camera, SOURCES.player1, SOURCES.overlay]);
  assert.deepEqual([obs.place(MATCH, SOURCES.camera), obs.place(MATCH, SOURCES.player1), device(SOURCES.player1)], [[320, 1280, 180, 720], [0, 320, 0, 500], 'ft']);
  assert.deepEqual(obs.names(MULTI_SCENE), LAYERS, 'not for 3-4 players');

  // Undo hides the camera with the layout, and the next Send brings it back.
  app.store.undo();
  await wait('hidden', () => obs.item(MATCH, SOURCES.player1).sceneItemEnabled === false);
  assert.equal(app.store.state.scenes.layout, 'right');
  await app.send('ask');
  assert.deepEqual([app.store.state.scenes.layout, obs.item(MATCH, SOURCES.player1).sceneItemEnabled], ['faces', true]);

  // Windows cannot open a camera twice, so a player and a caster with the same one share a source.
  assert.equal((await choose('c920', null, 'ft', 'ft')).code, 200);
  await app.send('ask');
  assert.deepEqual([obs.place(MATCH, SOURCES.caster1), obs.item(MATCH, SOURCES.player1).sceneItemEnabled, device(SOURCES.caster1), device(SOURCES.player1)], [[1600, 320, 0, 500], false, 'ft', '']);
  assert.deepEqual(obs.names(MATCH).at(-1), SOURCES.overlay);
  app.act({ type: 'pickLayout', layout: 'right' });
  await app.send('ask');
  assert.deepEqual([obs.item(MATCH, SOURCES.caster1).sceneItemEnabled, obs.item(CASTER, SOURCES.caster1).sceneItemEnabled, app.last().unsent], [false, true, []]);

  const before = obs.changes.length;
  await app.send('ask');
  assert.equal(obs.changes.length, before, 'a second Send changes nothing');
});
