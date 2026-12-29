import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { WebSocketServer } from 'ws';

const sha = (s: string) => createHash('sha256').update(s).digest('base64');
export const PASSWORD = 'obs-pass-7Q';
export const MAC = ['color_source_v3', 'browser_source', 'text_ft2_source_v2', 'macos-avcapture', 'macos-avcapture-fast'];
export const WINDOWS = ['color_source_v3', 'browser_source', 'text_gdiplus_v3', 'dshow_input'];
/** What OBS gives a new item. */
const FRESH = { positionX: 0, positionY: 0, rotation: 0, scaleX: 1, scaleY: 1, alignment: 5, boundsType: 'OBS_BOUNDS_NONE', boundsAlignment: 0, boundsWidth: 0, boundsHeight: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0, cropToBounds: false };

/** Stand-in for OBS: checks the password the way OBS documents it and remembers scenes, sources and places. */
export async function fakeObs(t: { after: (fn: () => void) => void }, kinds = WINDOWS, port = 0) {
  const scenes = new Map<string, any[]>([['Scene', []]]);
  const inputs = new Map<string, { kind: string; settings: any }>();
  /** Every request that changes something, in order. */
  const changes: { type: string; d: any }[] = [];
  const fake = { reloaded: [] as string[], live: 'Scene', fail: (_type: string, _d: any): boolean => false, password: PASSWORD, connections: 0 };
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
    GetSourceActive: (d) => ({ videoShowing: scenes.get(fake.live)!.some((i) => i.sourceName === d.sourceName) }),
    PressInputPropertiesButton: (d) => { if (d.propertyName !== 'refreshnocache') throw new Error('no such button'); fake.reloaded.push(d.inputName); },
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
    SetInputName: (d) => {
      inputs.set(d.newInputName, inputs.get(d.inputName)!);
      inputs.delete(d.inputName);
      for (const list of scenes.values()) for (const i of list) if (i.sourceName === d.inputName) i.sourceName = d.newInputName;
    },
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
