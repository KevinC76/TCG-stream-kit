import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocketServer } from 'ws';
import { createApp } from '../server/app.ts';
import { ObsError, SOURCES, connect, obsTarget } from '../server/obs.ts';
import { setup } from '../scripts/obs-setup.ts';
import type { Action } from '../shared/game.ts';
import { MULTI_SCENE, SCENES, type ObsStatus } from '../shared/scenes.ts';

const sha = (s: string) => createHash('sha256').update(s).digest('base64');
const PASSWORD = 'obs-pass-7Q';
const PIN = '123456';
const root = join(import.meta.dirname, '..');
const [MATCH, CASTER, WAITING] = [SCENES.match.obs, SCENES.caster.obs, SCENES.waiting.obs];
const MAC = ['color_source_v3', 'browser_source', 'text_ft2_source_v2', 'macos-avcapture', 'macos-avcapture-fast'];
const WINDOWS = ['color_source_v3', 'browser_source', 'text_gdiplus_v3', 'dshow_input'];
/** What OBS gives a new item. */
const FRESH = { positionX: 0, positionY: 0, rotation: 0, scaleX: 1, scaleY: 1, alignment: 5, boundsType: 'OBS_BOUNDS_NONE', boundsAlignment: 0, boundsWidth: 0, boundsHeight: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0, cropToBounds: false };

/** Stand-in for OBS: checks the password the way OBS documents it and remembers scenes, sources and places. */
async function fakeObs(t: TestContext, kinds = WINDOWS, port = 0) {
  const scenes = new Map<string, any[]>([['Scene', []]]);
  const inputs = new Map<string, { kind: string; settings: any }>();
  /** Every request that changes something, in order. */
  const changes: { type: string; d: any }[] = [];
  const fake = { live: 'Scene', fail: (_type: string, _d: any): boolean => false, password: PASSWORD, connections: 0 };
  const cameras = [{ itemName: '', itemValue: '' }, { itemName: 'Logitech C920', itemValue: 'c920' }, { itemName: 'FaceTime', itemValue: 'ft' }, { itemName: 'Unplugged', itemValue: 'gone', itemEnabled: false }];
  let id = 0;
  const add = (scene: string, sourceName: string, on = true, place = {}) => { scenes.get(scene)!.push({ sourceName, sceneItemId: ++id, sceneItemEnabled: on, sceneItemTransform: { ...FRESH, ...place } }); return { sceneItemId: id }; };
  const byId = (d: any) => scenes.get(d.sceneName)!.find((i) => i.sceneItemId === d.sceneItemId);
  const event = (eventType: string, eventData = {}) => { for (const c of server.clients) c.send(JSON.stringify({ op: 5, d: { eventType, eventIntent: 4, eventData } })); };
  const read: Record<string, ((d: any) => any) | undefined> = {
    GetVideoSettings: () => ({ baseWidth: 1366, baseHeight: 768 }),
    GetInputKindList: () => ({ inputKinds: kinds }),
    GetSceneList: () => ({ currentProgramSceneName: fake.live, scenes: [...scenes.keys()].map((sceneName) => ({ sceneName })) }),
    GetInputList: () => ({ inputs: [...inputs].map(([inputName, i]) => ({ inputName, inputKind: i.kind })) }),
    GetSceneItemList: (d) => ({ sceneItems: scenes.get(d.sceneName) }),
    GetGroupSceneItemList: (d) => ({ sceneItems: scenes.get(d.sceneName) }),
    GetInputSettings: (d) => ({ inputSettings: inputs.get(d.inputName)!.settings }),
    GetInputPropertiesListPropertyItems: (d) => (inputs.has(d.inputName) ? { propertyItems: cameras } : undefined),
  };
  const change: typeof read = {
    CreateScene: (d) => { scenes.set(d.sceneName, []); },
    CreateInput: (d) => {
      if (inputs.has(d.inputName)) throw new Error('a source with this name exists');
      if (kinds === MAC && d.inputKind === 'browser_source' && ![...inputs.values()].some((i) => i.kind === 'browser_source')) throw new Error('this crashes OBS on macOS');
      inputs.set(d.inputName, { kind: d.inputKind, settings: { ...d.inputSettings } });
      return add(d.sceneName, d.inputName, d.sceneItemEnabled);
    },
    CreateSceneItem: (d) => add(d.sceneName, d.sourceName, d.sceneItemEnabled),
    SetSceneItemIndex: (d) => { const l = scenes.get(d.sceneName)!; const [item] = l.splice(l.findIndex((i) => i.sceneItemId === d.sceneItemId), 1); l.splice(d.sceneItemIndex, 0, item); },
    SetSceneItemTransform: (d) => { Object.assign(byId(d).sceneItemTransform, d.sceneItemTransform); },
    SetSceneItemEnabled: (d) => { byId(d).sceneItemEnabled = d.sceneItemEnabled; },
    SetInputSettings: (d) => { Object.assign(inputs.get(d.inputName)!.settings, d.inputSettings); },
    SetCurrentProgramScene: (d) => { fake.live = d.sceneName; event('CurrentProgramSceneChanged', { sceneName: d.sceneName }); },
  };
  const server = new WebSocketServer({ port, host: '127.0.0.1' });
  server.on('connection', (ws) => {
    fake.connections++;
    ws.send(JSON.stringify({ op: 0, d: { authentication: { salt: 'salt', challenge: 'challenge' } } }));
    ws.on('message', (raw) => {
      const { op, d } = JSON.parse(raw.toString());
      if (op === 1) return d.authentication === sha(sha(fake.password + 'salt') + 'challenge') ? ws.send(JSON.stringify({ op: 2, d: {} })) : ws.close(4009);
      const type = d.requestType;
      const failed = fake.fail(type, d.requestData);
      let responseData: any;
      let ok = !failed && !!(read[type] ?? change[type]);
      if (ok) try {
        if (change[type]) changes.push({ type, d: d.requestData });
        responseData = structuredClone((read[type] ?? change[type])!(d.requestData));
      } catch { ok = false; }
      ws.send(JSON.stringify({ op: 7, d: { requestType: type, requestId: d.requestId, requestStatus: { result: ok, code: ok ? 100 : 700, ...(!ok && { comment: 'refused by the test' }) }, responseData } }));
    });
  });
  await new Promise((r) => server.once('listening', r));
  const close = () => { for (const c of server.clients) c.terminate(); server.close(); };
  t.after(close);
  const names = (scene: string) => scenes.get(scene)!.map((i) => i.sourceName);
  const item = (scene: string, source: string) => scenes.get(scene)!.find((i) => i.sourceName === source);
  /** Place in the numbers of shared/scenes.ts. */
  const place = (scene: string, source: string) => { const p = item(scene, source).sceneItemTransform; return [p.positionX, p.boundsWidth].map((n) => Math.round(n * 1920 / 1366)).concat([p.positionY, p.boundsHeight].map((n) => Math.round(n * 1080 / 768))); };
  return { port: (server.address() as AddressInfo).port, url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}`, scenes, inputs, changes, fake, add, names, item, place, event, close };
}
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
async function start(t: TestContext, obs: { url: string } | null, password = PASSWORD) {
  const dir = mkdtempSync(join(tmpdir(), 'overlay-obs-'));
  const said: string[] = [];
  for (const level of ['log', 'warn', 'error'] as const) t.mock.method(console, level, (...a: unknown[]) => { said.push(a.map(String).join(' ')); });
  const { app, store } = await createApp({ dataDir: dir, pin: PIN, port: 0, obs: obs && (() => ({ url: obs.url, password })), obsRetryMs: 30 });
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
  assert.equal(app.last().unsent.filter((l) => /^Scene/.test(l)).length, 4);
  const first = await app.send('ask');
  assert.deepEqual([first.code, first.body.unsent, first.body.needsBrowserSource, first.body.busy], [200, [], false, false]);
  assert.deepEqual([...obs.scenes.keys()], ['Scene', MATCH, MULTI_SCENE, CASTER, WAITING]);
  assert.deepEqual([MATCH, MULTI_SCENE, CASTER, WAITING].map(obs.names), [LAYERS, LAYERS, [SOURCES.casterBackground, SOURCES.caster], [SOURCES.waiting]]);
  assert.deepEqual([SOURCES.background, SOURCES.overlay, SOURCES.casterBackground, SOURCES.caster, SOURCES.waiting].map((n) => obs.inputs.get(n)!.settings.url.replace('http://localhost:0', '')), ['/background/match', '/overlay', '/background/caster', '/caster', '/waiting']);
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
  assert.deepEqual([MATCH, MULTI_SCENE, CASTER, WAITING].map(obs.names), [LAYERS, LAYERS, [SOURCES.casterBackground, SOURCES.caster], [SOURCES.waiting]]);
  assert.deepEqual([obs.inputs.get(SOURCES.overlay)!.settings.width, obs.place(MATCH, SOURCES.overlay)], [1920, [0, 1920, 0, 1080]]);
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
  assert.equal(obs.item(MATCH, SOURCES.camera).sceneItemTransform.positionX, 77);
  assert.equal(obs.place(MULTI_SCENE, SOURCES.camera)[0], 0);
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
  assert.deepEqual([picked.code, picked.body.chosen], [200, { table: 'c920', caster1: 'ft', caster2: null }]);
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
  assert.deepEqual([obs.names(MATCH), obs.changes.filter((c) => c.type === 'CreateScene').length], [LAYERS, 4]);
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
  assert.deepEqual((await app.api('/cameras', { table: 'c920', caster1: 'ft', caster2: null })).body.chosen, { table: 'c920', caster1: 'ft', caster2: null });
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
