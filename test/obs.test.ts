import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { WebSocketServer } from 'ws';
import { ObsError, SCENES, SOURCES, connect, setup } from '../scripts/obs-setup.ts';

const sha = (s: string) => createHash('sha256').update(s).digest('base64');

/** Stand-in for OBS: checks the password the way OBS documents it and remembers scenes and sources. */
async function fakeObs(t: TestContext, kinds: string[]) {
  const scenes = new Map<string, any[]>([['Scene', []]]);
  const inputs = new Map<string, { kind: string; settings: any }>();
  const moves: string[] = [];
  const cameras = [{ itemName: '', itemValue: '' }, { itemName: 'Logitech C920', itemValue: 'c920' }, { itemName: 'FaceTime', itemValue: 'ft' }];
  let id = 0;
  const add = (scene: string, sourceName: string) => { scenes.get(scene)!.push({ sourceName, sceneItemId: ++id }); return { sceneItemId: id }; };
  const handlers: Record<string, ((d: any) => any) | undefined> = {
    GetVideoSettings: () => ({ baseWidth: 1366, baseHeight: 768 }),
    GetInputKindList: () => ({ inputKinds: kinds }),
    GetSceneList: () => ({ scenes: [...scenes.keys()].map((sceneName) => ({ sceneName })) }),
    GetInputList: () => ({ inputs: [...inputs].map(([inputName, i]) => ({ inputName, inputKind: i.kind })) }),
    GetSceneItemList: (d) => ({ sceneItems: scenes.get(d.sceneName) }),
    CreateScene: (d) => { scenes.set(d.sceneName, []); },
    CreateInput: (d) => { inputs.set(d.inputName, { kind: d.inputKind, settings: d.inputSettings }); return add(d.sceneName, d.inputName); },
    GetSceneItemId: (d) => ({ sceneItemId: scenes.get(d.sceneName)!.find((i) => i.sourceName === d.sourceName).sceneItemId }),
    CreateSceneItem: (d) => add(d.sceneName, d.sourceName),
    SetSceneItemIndex: (d) => { const l = scenes.get(d.sceneName)!; const [item] = l.splice(l.findIndex((i) => i.sceneItemId === d.sceneItemId), 1); l.splice(d.sceneItemIndex, 0, item); },
    SetSceneItemTransform: (d) => { moves.push(d.sceneName); },
    SetInputSettings: (d) => { Object.assign(inputs.get(d.inputName)!.settings, d.inputSettings); },
    GetInputSettings: (d) => ({ inputSettings: inputs.get(d.inputName)!.settings }),
    GetInputPropertiesListPropertyItems: () => ({ propertyItems: cameras }),
  };
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  server.on('connection', (ws) => {
    ws.send(JSON.stringify({ op: 0, d: { authentication: { salt: 'salt', challenge: 'challenge' } } }));
    ws.on('message', (raw) => {
      const { op, d } = JSON.parse(raw.toString());
      if (op === 1) return d.authentication === sha(sha('secret' + 'salt') + 'challenge') ? ws.send(JSON.stringify({ op: 2, d: {} })) : ws.close(4009);
      const handler = handlers[d.requestType];
      const responseData = handler?.(d.requestData);
      ws.send(JSON.stringify({ op: 7, d: { requestType: d.requestType, requestId: d.requestId, requestStatus: { result: !!handler, code: handler ? 100 : 204 }, responseData } }));
    });
  });
  await new Promise((r) => server.once('listening', r));
  t.after(() => { for (const c of server.clients) c.terminate(); server.close(); });
  return { url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}`, scenes, inputs, moves };
}
const MAC = ['color_source_v3', 'browser_source', 'text_ft2_source_v2', 'macos-avcapture', 'macos-avcapture-fast'];
const WINDOWS = ['color_source_v3', 'browser_source', 'text_gdiplus_v3', 'dshow_input'];
const overlayUrl = 'http://localhost:3000/overlay';

for (const [name, kinds] of [['macOS', MAC], ['Windows', WINDOWS]] as const) test(`OBS setup on ${name}: overlay above the camera, and a second run changes nothing`, async (t) => {
  const obs = await fakeObs(t, [...kinds]);
  const { call, close } = await connect(obs.url, 'secret');
  let first = await setup(call, { overlayUrl });
  assert.equal(first.byHand, name === 'macOS');
  if (first.byHand) {
    // Creating the first Browser source over WebSocket crashes OBS on macOS, so the script must not do it.
    assert.ok(![...obs.inputs.values()].some((i) => i.kind === 'browser_source'));
    obs.inputs.set(SOURCES.overlay, { kind: 'browser_source', settings: { url: 'https://obsproject.com/browser-source' } });
    obs.scenes.get(SCENES.match)!.unshift({ sourceName: SOURCES.overlay, sceneItemId: 99 });
    first = await setup(call, { overlayUrl });
    assert.equal(first.byHand, false);
  }
  assert.deepEqual([...obs.scenes.keys()], ['Scene', ...Object.values(SCENES)]);
  for (const s of [SCENES.match, SCENES.multi]) assert.deepEqual(obs.scenes.get(s)!.map((i) => i.sourceName), [SOURCES.backdrop, SOURCES.camera, SOURCES.overlay]);
  assert.equal(obs.inputs.get(SOURCES.overlay)!.settings.url, overlayUrl);
  assert.deepEqual(obs.scenes.get(SCENES.waiting)!.map((i) => i.sourceName), [SOURCES.backdrop, SOURCES.waiting]);
  assert.equal(obs.inputs.get(SOURCES.waiting)!.settings.url, 'http://localhost:3000/waiting');
  assert.deepEqual([first.cameras, first.chosen], [['Logitech C920', 'FaceTime'], null]);
  const moves = obs.moves.length;
  const second = await setup(call, { overlayUrl, camera: 'logitech' });
  assert.deepEqual([second.added, obs.moves.length, second.chosen], [[], moves, 'Logitech C920']);
  assert.equal(obs.inputs.get(SOURCES.camera)!.settings[name === 'macOS' ? 'device' : 'video_device_id'], 'c920');
  await assert.rejects(setup(call, { overlayUrl, camera: 'gopro' }), /No camera matches/);
  assert.equal((await setup(call, { overlayUrl })).chosen, 'Logitech C920');
  close();
});

test('OBS setup explains a wrong password and a closed OBS', async (t) => {
  const obs = await fakeObs(t, MAC);
  await assert.rejects(connect(obs.url, 'wrong'), /refused the password/);
  await assert.rejects(connect('ws://127.0.0.1:9', ''), (e) => e instanceof ObsError && /Enable WebSocket server/.test(e.message));
});
