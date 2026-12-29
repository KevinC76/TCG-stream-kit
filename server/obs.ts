/**
 * Everything the app does in OBS, over OBS's built-in WebSocket server on this computer.
 * It only touches its own scenes and sources (names that start with "TCG"), never deletes anything,
 * and never starts or stops the stream. The web page and the "Connect OBS" file both use this code.
 */
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { readJson, writeAtomic } from './files.ts';
import type { Store } from './store.ts';
import { table, type MatchState } from '../shared/game.ts';
import { LAYOUTS, MULTI_SCENE, SCENES, SCENE_IDS, casterCamera, playerCamera, tableCamera, type Layout, type ObsStatus, type Rect, type SceneId } from '../shared/scenes.ts';

export const SOURCES = {
  background: 'TCG Background', camera: 'TCG Table Camera', overlay: 'TCG Overlay',
  casterBackground: 'TCG Caster Background', caster1: 'TCG Caster Camera 1', caster2: 'TCG Caster Camera 2', caster: 'TCG Caster Page',
  player1: 'TCG Player Camera 1', player2: 'TCG Player Camera 2',
  waiting: 'TCG Waiting Page', metagame: 'TCG Metagame Page', bracket: 'TCG Top Cut Page',
  /** Made by versions without background pages. It stays where it is, under the background page. */
  backdrop: 'TCG Backdrop',
};
const PATHS: Record<string, string> = {
  [SOURCES.background]: '/background/match', [SOURCES.overlay]: '/overlay',
  [SOURCES.casterBackground]: '/background/caster', [SOURCES.caster]: '/caster', [SOURCES.waiting]: '/waiting',
  [SOURCES.metagame]: '/metagame', [SOURCES.bracket]: '/bracket',
};
/** The first one with a camera owns it: Windows cannot open one camera twice, so other places use the same source. */
const ROLES = { table: SOURCES.camera, caster1: SOURCES.caster1, caster2: SOURCES.caster2, player1: SOURCES.player1, player2: SOURCES.player2 };
type Role = keyof typeof ROLES;
const CAMERAS = Object.values(ROLES);
const roleOf = (source: string) => (Object.keys(ROLES) as Role[]).find((r) => ROLES[r] === source)!;

type Data = Record<string, any>;
export type Call = (requestType: string, requestData?: Data) => Promise<Data>;
export class ObsError extends Error {
  why: 'closed' | 'password' | 'step';
  constructor(message: string, why: ObsError['why'] = 'step') { super(message); this.why = why; }
}

const sha = (s: string) => createHash('sha256').update(s).digest('base64');
const HELP = `Could not connect to OBS. In OBS:
  1. Open Tools > WebSocket Server Settings.
  2. Check "Enable WebSocket server", then click OK.
  3. Try again.`;
const REQUEST_MS = 10_000;

/** OBS keeps its own WebSocket password on this computer, so nobody has to type it. */
function savedLogin() {
  const base = process.platform === 'win32' ? process.env.APPDATA ?? '' : process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support') : join(homedir(), '.config');
  const c = readJson<Data>(join(base, 'obs-studio', 'plugin_config', 'obs-websocket', 'config.json'), {}, false);
  return { password: String(c.server_password ?? ''), port: Number(c.server_port) || 4455 };
}

export type Target = () => { url: string; password: string };
/** OBS_PORT=0 turns the connection off: null means nothing ever tries to connect. */
export function obsTarget(env: Record<string, string | undefined> = process.env): Target | null {
  if (env.OBS_PORT !== undefined && !(Number(env.OBS_PORT) > 0)) return null;
  return () => {
    const saved = savedLogin(); // read every time: the password can change while the server runs
    return { url: `ws://127.0.0.1:${env.OBS_PORT ?? saved.port}`, password: env.OBS_PASSWORD ?? saved.password };
  };
}

interface Listeners { events: number; onEvent: (type: string, data: Data) => void; onClose: () => void }
/** Connects and signs in. Message numbers: 0 hello, 1 identify, 2 identified, 5 event, 6 request, 7 response. */
export async function connect(url: string, password: string, listeners?: Listeners): Promise<{ call: Call; close: () => void }> {
  const ws = new WebSocket(url);
  const waiting = new Map<string, { resolve: (d: Data) => void; reject: (e: Error) => void }>();
  await new Promise<void>((resolve, reject) => {
    let ready = false;
    const timer = setTimeout(() => { ws.close(); reject(new ObsError(HELP, 'closed')); }, 5000);
    const end = (error?: Error) => { clearTimeout(timer); if (error) reject(error); else resolve(); };
    ws.onerror = () => end(new ObsError(HELP, 'closed'));
    ws.onclose = (e) => {
      const error = e.code === 4009
        ? new ObsError('OBS refused the password. Set OBS_PASSWORD to the one in Tools > WebSocket Server Settings > Show Connect Info.', 'password')
        : new ObsError('OBS closed the connection.', 'closed');
      end(error);
      for (const w of waiting.values()) w.reject(error);
      waiting.clear();
      if (ready) listeners?.onClose();
    };
    ws.onmessage = (e) => {
      let op: number, d: Data;
      try { ({ op, d } = JSON.parse(String(e.data))); } catch { return ws.close(); } // some other program uses this port
      if (op === 0) {
        const auth = d?.authentication;
        ws.send(JSON.stringify({ op: 1, d: { rpcVersion: 1, eventSubscriptions: listeners?.events ?? 0, ...(auth && { authentication: sha(sha(password + auth.salt) + auth.challenge) }) } }));
      }
      if (op === 2) { ready = true; end(); }
      if (op === 5) listeners?.onEvent(String(d?.eventType), d?.eventData ?? {});
      if (op === 7) {
        const w = waiting.get(d.requestId);
        waiting.delete(d.requestId);
        if (d.requestStatus.result) w?.resolve(d.responseData ?? {});
        else w?.reject(new ObsError(`${d.requestType}: ${d.requestStatus.comment ?? d.requestStatus.code}`));
      }
    };
  });
  let id = 0;
  const call: Call = (requestType, requestData = {}) => new Promise((resolve, reject) => {
    if (ws.readyState !== WebSocket.OPEN) return reject(new ObsError('OBS closed the connection.', 'closed'));
    const requestId = String(++id);
    // An open dialog in OBS can hold up its answers.
    const timer = setTimeout(() => { waiting.delete(requestId); reject(new ObsError(`${requestType}: OBS did not answer. Close any open window in OBS.`)); }, REQUEST_MS);
    waiting.set(requestId, { resolve: (d) => { clearTimeout(timer); resolve(d); }, reject: (e) => { clearTimeout(timer); reject(e); } });
    ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
  });
  return { call, close: () => ws.close() };
}

export type Choice = ObsStatus['chosen'];
/** set = where the app last put it. kept = the operator chose to keep `at` although the app wanted `want`. */
interface Placed { set: Data; adding?: boolean; kept?: { at: Data; want: Data } }
export interface Memory { chosen: Choice; sent: Choice; canvas: { width: number; height: number } | null; placed: Record<string, Placed> }

const isObject = (v: unknown): v is Data => !!v && typeof v === 'object' && !Array.isArray(v);
const memoryFile = (dir: string) => join(dir, 'obs.json');
/** Read again for every use: "Connect OBS" is another process that writes the same file. */
export function loadMemory(dir: string): Memory {
  const m = readJson<Data>(memoryFile(dir), {});
  const choice = (v: any): Choice => ({ table: cameraId(v?.table) ?? null, caster1: cameraId(v?.caster1) ?? null, caster2: cameraId(v?.caster2) ?? null, player1: cameraId(v?.player1) ?? null, player2: cameraId(v?.player2) ?? null });
  return {
    chosen: choice(m.chosen), sent: choice(m.sent),
    canvas: m.canvas?.width > 0 && m.canvas?.height > 0 ? m.canvas : null,
    placed: Object.fromEntries(Object.entries(isObject(m.placed) ? m.placed : {}).filter(([, p]) => isObject(p) && isObject(p.set))
      .map(([key, { kept, ...p }]) => [key, isObject(kept) && isObject(kept.at) && isObject(kept.want) ? { ...p, kept } : p])) as Memory['placed'],
  };
}
export function saveMemory(dir: string, memory: Memory) {
  mkdirSync(dir, { recursive: true });
  writeAtomic(memoryFile(dir), memory);
}
/** undefined = not something that can be a camera. */
const cameraId = (v: unknown) => (v === null ? null : typeof v === 'string' && v && v.length <= 1000 ? v : undefined);

/** What OBS has right now, as far as the app is concerned. */
interface Snapshot {
  width: number; height: number;
  live: string;
  scenes: Map<string, Data[]>;
  /** Sources the user put in a group. They are left alone. */
  grouped: Set<string>;
  inputs: Map<string, string>;
  settings: Map<string, Data>;
  browserKind: string; cameraKind: string;
  /** The setting that holds the camera, which differs per system. */
  device: string;
  needsBrowserSource: boolean;
}

export async function inspect(call: Call): Promise<Snapshot> {
  const [video, kindList, sceneList, inputList] = await Promise.all([call('GetVideoSettings'), call('GetInputKindList', { unversioned: false }), call('GetSceneList'), call('GetInputList')]);
  const kind = (...wanted: RegExp[]) => {
    const found = wanted.map((w) => (kindList.inputKinds as string[]).find((k) => w.test(k))).find(Boolean);
    if (!found) throw new ObsError(`This OBS has no source type like ${wanted[0].source}.`);
    return found;
  };
  const cameraKind = kind(/^macos-avcapture$/, /^av_capture_input/, /^dshow_input/, /^v4l2_input/);
  const inputs = new Map((inputList.inputs as Data[]).map((i) => [i.inputName as string, String(i.inputKind)]));
  const own = new Set<string>([...SCENE_IDS.map((id) => SCENES[id].obs), MULTI_SCENE]);
  const names = (sceneList.scenes as Data[]).map((s) => s.sceneName as string).filter((n) => own.has(n));
  const lists = await Promise.all(names.map(async (sceneName) => (await call('GetSceneItemList', { sceneName })).sceneItems as Data[]));
  const grouped = new Set<string>();
  await Promise.all(names.flatMap((name, i) => lists[i].filter((item) => item.isGroup).map(async (g) => {
    for (const item of (await call('GetGroupSceneItemList', { sceneName: g.sourceName })).sceneItems as Data[]) grouped.add(`${name} > ${item.sourceName}`);
  })));
  const settings = new Map(await Promise.all([...Object.keys(PATHS), ...CAMERAS].filter((n) => inputs.has(n))
    .map(async (inputName) => [inputName, (await call('GetInputSettings', { inputName })).inputSettings as Data] as const)));
  const mac = /^(macos|av_capture)/.test(cameraKind);
  return {
    width: video.baseWidth, height: video.baseHeight, live: String(sceneList.currentProgramSceneName ?? ''),
    scenes: new Map(names.map((n, i) => [n, lists[i]])), grouped, inputs, settings,
    browserKind: kind(/^browser_source/), cameraKind,
    device: cameraKind.startsWith('dshow') ? 'video_device_id' : cameraKind.startsWith('v4l2') ? 'device_id' : 'device',
    // On macOS, OBS starts its browser engine on whichever thread asks first. Over WebSocket that is the
    // wrong one: pages stay blank and OBS crashes. So the first Browser source has to be added by hand.
    needsBrowserSource: mac && ![...inputs.values()].some((k) => k.startsWith('browser_source')),
  };
}

/**
 * The Browser source that was added by hand but kept the name "Browser". Left alone, its example page would lie over the match.
 * Only one that still shows that example page, in the app's own scene, is taken.
 */
export async function adopt(call: Call, snap: Snapshot): Promise<Snapshot> {
  if (snap.inputs.has(SOURCES.overlay)) return snap;
  const names = [...new Set((snap.scenes.get(SCENES.match.obs) ?? []).map((i) => i.sourceName as string))].filter((n) => !(n in PATHS) && snap.inputs.get(n)?.startsWith('browser_source'));
  const pages = await Promise.all(names.map(async (inputName) => (await call('GetInputSettings', { inputName })).inputSettings));
  const found = names.filter((_, i) => !pages[i].is_local_file && (!pages[i].url || /^https:\/\/obsproject\.com(\/|$)/.test(pages[i].url)));
  if (found.length !== 1) return snap;
  await call('SetInputName', { inputName: found[0], newInputName: SOURCES.overlay });
  return inspect(call);
}

/** OBS only lists cameras through a camera source, so this is empty until there is one: the app's, or one of the user's. */
export async function listCameras(call: Call, snap: Snapshot): Promise<ObsStatus['cameras']> {
  const inputName = CAMERAS.find((n) => snap.inputs.has(n)) ?? [...snap.inputs].find(([, k]) => k === snap.cameraKind)?.[0];
  if (!inputName) return [];
  const { propertyItems } = await call('GetInputPropertiesListPropertyItems', { inputName, propertyName: snap.device });
  return (propertyItems as Data[]).filter((c) => c.itemValue && c.itemEnabled !== false).map((c) => ({ id: String(c.itemValue), name: String(c.itemName) }));
}

export interface Goal { layout: Layout; show: { card: boolean; logos: boolean }; casterCameras: 1 | 2; cameras: Choice; base: string }
/** rect: 'page' fills the canvas, null means the source is not used in this scene. */
interface Want { source: string; rect: Rect | 'page' | null; /** Belongs to another scene, so the user may have put it here. */ guest?: boolean }

/** Bottom to top. The match scenes share the camera and both pages. */
function design(goal: Goal): [string, Want[]][] {
  const owner = (id: string | null): string | null => (id === null ? null : ROLES[(Object.keys(ROLES) as Role[]).find((r) => goal.cameras[r] === id)!]);
  const faces = goal.layout === 'faces' ? [owner(goal.cameras.player1), owner(goal.cameras.player2)] : [];
  const match = (sides: number): Want[] => [
    { source: SOURCES.background, rect: 'page' },
    { source: SOURCES.camera, rect: tableCamera(goal.layout, sides, goal.show) },
    ...(sides > 2 ? [] : CAMERAS.slice(1).map((source): Want => { const i = faces.indexOf(source); return { source, rect: i < 0 ? null : playerCamera(i as 0 | 1), guest: source === SOURCES.caster1 || source === SOURCES.caster2 }; })),
    { source: SOURCES.overlay, rect: 'page' },
  ];
  const slots = [goal.cameras.caster1, goal.cameras.caster2].slice(0, goal.casterCameras).map(owner);
  return [
    [SCENES.match.obs, match(2)],
    [MULTI_SCENE, match(3)],
    [SCENES.caster.obs, [
      { source: SOURCES.casterBackground, rect: 'page' },
      ...CAMERAS.slice(0, 3).map((source): Want => { const i = slots.indexOf(source); return { source, rect: i < 0 ? null : casterCamera(i as 0 | 1, goal.casterCameras) }; }),
      { source: SOURCES.caster, rect: 'page' },
    ]],
    ...(['waiting', 'metagame', 'bracket'] as const).map((id): [string, Want[]] => [SCENES[id].obs, [{ source: SOURCES[id], rect: 'page' }]]),
  ];
}

type Canvas = { width: number; height: number };
function transform(rect: Rect | 'page', canvas: Canvas): Data {
  const r = rect === 'page' ? { x: 0, y: 0, width: 1920, height: 1080 } : rect;
  const [sx, sy] = [canvas.width / 1920, canvas.height / 1080];
  return {
    positionX: r.x * sx, positionY: r.y * sy, rotation: 0, alignment: 5, boundsAlignment: 0, boundsWidth: r.width * sx, boundsHeight: r.height * sy,
    cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0,
    ...(rect === 'page' ? { boundsType: 'OBS_BOUNDS_SCALE_INNER' } : { boundsType: 'OBS_BOUNDS_SCALE_OUTER', cropToBounds: true }),
  };
}
/** OBS rounds a little, and older versions do not report every field. */
const near = (now: Data, set: Data) => Object.entries(set).every(([k, v]) => now[k] === undefined || (typeof v === 'number' ? Math.abs(now[k] - v) <= 1 : now[k] === v));

/** Without a record (made by an older version, or the data folder is gone): every place the app could have used. */
function usualPlaces(scene: string, source: string, snap: Snapshot): Data[] {
  if (source in PATHS) return [transform('page', snap)];
  if (scene !== SCENES.caster.obs && source !== SOURCES.camera) return [playerCamera(0), playerCamera(1)].map((r) => transform(r, snap));
  if (scene === SCENES.caster.obs) return [casterCamera(0, 1), casterCamera(0, 2), casterCamera(1, 2)].map((r) => transform(r, snap));
  const rects = (Object.keys(LAYOUTS) as Layout[]).flatMap((l) => [true, false].map((on) => tableCamera(l, scene === MULTI_SCENE ? 3 : 2, { card: on, logos: on })));
  // Before the backdrop existed, the camera filled the screen.
  const first = snap.scenes.get(scene)?.some((i) => i.sourceName === SOURCES.backdrop) ? [] : [transform('page', snap)];
  return [...rects.map((r) => transform(r, snap)), ...first];
}

/** what = for an error ("Could not <what>"). line = for the list of unsent changes; '' when another line covers it. */
interface Step { what: string; line: string; run: () => Promise<unknown> }
export interface Plan { build: Step[]; move: Step[]; /** Caster and player cameras that are hidden now. */ show: (Step & { scene: string })[]; moved: { name: string; keep: () => void; replace: Step }[]; settle: () => void; added: string[] }

/** Compares OBS with the goal. Nothing changes until the steps run. No steps = up to date. */
export function plan(call: Call, snap: Snapshot, goal: Goal, memory: Memory): Plan {
  const { placed } = memory;
  const inputs = new Set(snap.inputs.keys());
  const result: Plan = { build: [], move: [], show: [], moved: [], added: [], settle: () => { memory.canvas = { width: snap.width, height: snap.height }; } };
  const current = (source: string): string => String(snap.settings.get(source)?.[snap.device] ?? '');
  const tableId = goal.cameras.table ?? (current(SOURCES.camera) || null);
  const scenes = design({ ...goal, cameras: { ...goal.cameras, table: tableId } });
  const page = (source: string): Data => ({
    url: goal.base + PATHS[source], width: 1920, height: 1080, fps_custom: true, restart_when_active: false,
    // A background never moves. Pages outside the match only use memory while their scene is shown.
    fps: source === SOURCES.background || source === SOURCES.casterBackground ? 10 : 30,
    shutdown: source !== SOURCES.background && source !== SOURCES.overlay,
  });
  const camera = (source: string): string => {
    if (source === SOURCES.camera) return tableId ?? '';
    const used = scenes.some(([, wants]) => wants.some((w) => w.source === source && w.rect));
    return used ? goal.cameras[roleOf(source)] ?? '' : '';
  };
  const cameraSettings = (id: string, name?: string): Data => ({ [snap.device]: id, ...(snap.device === 'device' && name && { device_name: name }) });

  // Cameras first let go of a device that another source needs, because Windows opens a camera only once.
  const changed = CAMERAS.filter((s) => snap.inputs.has(s) && current(s) !== camera(s));
  const set = (source: string, id: string) => call('SetInputSettings', { inputName: source, inputSettings: cameraSettings(id, cameraNames.get(id)), overlay: true });
  for (const source of changed.filter((s) => current(s) && (!camera(s) || CAMERAS.some((o) => o !== s && camera(o) === current(s)))))
    result.build.push({ what: `free the camera of "${source}"`, line: '', run: () => set(source, '') });
  for (const source of changed.filter((s) => camera(s)))
    result.build.push({ what: `choose the camera of "${source}"`, line: cameraLine(source, camera(source)), run: () => set(source, camera(source)) });

  const addresses = new Set<string>();
  for (const [scene, wants] of scenes) {
    const items = snap.scenes.get(scene);
    if (!items) result.build.push({ what: `add the scene "${scene}"`, line: `Scene "${scene}" is not in OBS yet`, run: async () => { await call('CreateScene', { sceneName: scene }); result.added.push(scene); } });
    for (const { source, rect, guest } of wants) {
      const key = `${scene} > ${source}`;
      const isPage = source in PATHS;
      if (snap.grouped.has(key) || (isPage && snap.needsBrowserSource)) continue;
      const item = items?.find((i) => i.sourceName === source);
      const record = placed[key];
      const wrongAddress = isPage && snap.inputs.has(source) && snap.settings.get(source)?.url !== goal.base + PATHS[source];
      // The Browser source that a Mac user added by hand still has OBS's own settings.
      const byHand = wrongAddress && !record && !/\/overlay$/.test(String(snap.settings.get(source)?.url)) && source === SOURCES.overlay && scene === SCENES.match.obs;
      if (wrongAddress && !addresses.has(source)) {
        addresses.add(source);
        const settings = byHand ? page(source) : { url: goal.base + PATHS[source] };
        result.build.push({ what: `set the address of "${source}"`, line: `Address of "${source}"`, run: () => call('SetInputSettings', { inputName: source, inputSettings: settings, overlay: true }) });
      }
      const enable = (sceneItemId: number, sceneItemEnabled: boolean) => call('SetSceneItemEnabled', { sceneName: scene, sceneItemId, sceneItemEnabled });
      if (!rect) {
        if (guest && !record) continue;
        if (item?.sceneItemEnabled !== false && item) result.move.push({ what: `hide "${source}" in "${scene}"`, line: `"${source}" in "${scene}"`, run: () => enable(item.sceneItemId, false) });
        continue;
      }
      const target = transform(rect, snap);
      const move = async (sceneItemId: number) => { await call('SetSceneItemTransform', { sceneName: scene, sceneItemId, sceneItemTransform: target }); placed[key] = { set: target }; };
      /** Puts a new item in its place and layer before anyone sees it. */
      const finish = async (sceneItemId: number) => {
        await call('SetSceneItemTransform', { sceneName: scene, sceneItemId, sceneItemTransform: target });
        const others = ((await call('GetSceneItemList', { sceneName: scene })).sceneItems as Data[]).filter((i) => i.sceneItemId !== sceneItemId).map((i) => i.sourceName);
        const above = wants.slice(wants.findIndex((w) => w.source === source) + 1).map((w) => others.indexOf(w.source)).find((i) => i >= 0) ?? others.length;
        const background = source === SOURCES.background || source === SOURCES.casterBackground;
        await call('SetSceneItemIndex', { sceneName: scene, sceneItemId, sceneItemIndex: background ? others.indexOf(SOURCES.backdrop) + 1 : above });
        await enable(sceneItemId, true);
        placed[key] = { set: target };
      };
      if (!item) {
        result.build.push({
          what: `add "${source}" to "${scene}"`, line: items ? `"${source}" is not in "${scene}" yet` : '',
          run: async () => {
            placed[key] = { set: target, adding: true }; // if this stops halfway, the next Send finishes it
            const { sceneItemId } = inputs.has(source)
              ? await call('CreateSceneItem', { sceneName: scene, sourceName: source, sceneItemEnabled: false })
              : await call('CreateInput', { sceneName: scene, inputName: source, inputKind: isPage ? snap.browserKind : snap.cameraKind, inputSettings: isPage ? page(source) : camera(source) ? cameraSettings(camera(source), cameraNames.get(camera(source))) : {}, sceneItemEnabled: false });
            inputs.add(source);
            await finish(sceneItemId);
            result.added.push(key);
          },
        });
        continue;
      }
      const id = item.sceneItemId as number;
      const now = (item.sceneItemTransform ?? {}) as Data;
      const place: Step = { what: `move "${source}" in "${scene}"`, line: `Place of "${source}" in "${scene}"`, run: () => move(id) };
      if (record?.adding || byHand) result.build.push({ ...place, line: `"${source}" in "${scene}"`, run: () => finish(id) });
      else {
        if (near(now, target)) { const { settle } = result; result.settle = () => { settle(); placed[key] = { set: target }; }; }
        else if (record ? near(now, record.set) : usualPlaces(scene, source, snap).some((p) => near(now, p))) result.move.push(place);
        else if (!(record?.kept && near(now, record.kept.at) && near(target, record.kept.want)))
          result.moved.push({ name: `"${source}" in "${scene}"`, replace: place, keep: () => { placed[key] = { set: record?.set ?? target, kept: { at: Object.fromEntries(Object.keys(target).map((k) => [k, now[k]])), want: target } }; } });
        // Only the caster and player cameras are switched on and off by the app. What else the user hid stays hidden.
        if (!isPage && (scene === SCENES.caster.obs || source !== SOURCES.camera) && item.sceneItemEnabled === false) result.show.push({ scene, what: `show "${source}" in "${scene}"`, line: `"${source}" in "${scene}"`, run: () => enable(id, true) });
      }
    }
  }
  return result;
}

/** Camera names by id, for messages and for macOS, which stores the name next to the id. */
const cameraNames = new Map<string, string>();
export const rememberNames = (cameras: ObsStatus['cameras']) => { for (const c of cameras) cameraNames.set(c.id, c.name); };
const cameraLine = (source: string, id: string | null) => `${source.replace(/^TCG /, '')}: ${id === null ? 'none' : cameraNames.get(id) ?? 'another camera'}`;

/** Runs a plan. New things first, then every move at once, so the picture changes in one go. */
export async function carryOut(p: Plan, moved: 'keep' | 'replace') {
  const run = async (step: Step) => {
    try { await step.run(); } catch (err) { throw new ObsError(`Could not ${step.what}. ${(err as Error).message}`, err instanceof ObsError ? err.why : 'step'); }
  };
  for (const step of p.build) await run(step);
  const results = await Promise.allSettled([...p.move, ...p.show, ...(moved === 'replace' ? p.moved.map((m) => m.replace) : [])].map(run));
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;
  if (moved === 'keep') for (const m of p.moved) m.keep();
  p.settle();
}

const count = (c: Pick<Choice, 'caster2'>): 1 | 2 => (c.caster2 === null ? 1 : 2);
export const goalOf = (s: MatchState, base: string, cameras: Choice, next = false): Goal => ({
  layout: next ? s.scenes.nextLayout : s.scenes.layout, show: s.scenes.show, casterCameras: next ? count(cameras) : s.scenes.casterCameras, cameras, base,
});
const matchScene = (sides: number) => (sides > 2 ? MULTI_SCENE : SCENES.match.obs);
const sceneId = (name: string): SceneId | null => (name === MULTI_SCENE ? 'match' : SCENE_IDS.find((id) => SCENES[id].obs === name) ?? null);

/** Scenes (4), inputs (8) and scene collections (2). Not item positions: those fire many times a second while dragging. */
const EVENTS = 2 | 4 | 8;
const PAGE_MS = 6000;
const RETRY_MS = 2000;
const MAX_RETRY_MS = 30_000;
const PROBLEMS = {
  closed: 'OBS is closed, or its WebSocket server is off. Open OBS, then check Tools > WebSocket Server Settings > Enable WebSocket server.',
  password: 'OBS refused the password. In OBS, open Tools > WebSocket Server Settings, click OK, then wait a moment.',
  off: 'The connection to OBS is turned off on this computer (OBS_PORT=0).',
};

export type SendResult = { status: ObsStatus } | { moved: string[] };

/** The server's one connection to OBS. */
export class Obs {
  status: ObsStatus;
  private connection: { call: Call; close: () => void } | null = null;
  /** The try to connect that is going on now. */
  private opening: Promise<void> | null = null;
  private stopped = false;
  private delay = RETRY_MS;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private reread: ReturnType<typeof setTimeout> | undefined;
  /** One job at a time: two operators can press Send together. */
  private queue: Promise<unknown> = Promise.resolve();
  /** Counts changes of scene collection. Item numbers of one collection mean something else in the next. */
  private collection = 0;
  private jobCollection = 0;
  /** The last scene change that OBS reported, and how many there were. */
  private live = '';
  private liveChanges = 0;
  private look: { camera: string; casterCameras: number; multi: boolean; faces: boolean };
  private pageCheck: ReturnType<typeof setTimeout> | undefined;
  private store: Store;
  private opts: { target: Target | null; base: string; dir: string; retryMs?: number; pageMs?: number; /** Paths of our pages that OBS has open now. */ pages: () => Set<string> };
  private onStatus: (s: ObsStatus) => void;

  constructor(store: Store, opts: Obs['opts'], onStatus: (s: ObsStatus) => void) {
    this.store = store; this.opts = opts; this.onStatus = onStatus;
    this.delay = opts.retryMs ?? RETRY_MS;
    // Starts at the time, so it also goes up when the server starts again.
    this.status = { seq: Date.now(), connected: false, problem: opts.target ? PROBLEMS.closed : PROBLEMS.off, scene: null, cameras: [], chosen: loadMemory(opts.dir).chosen, unsent: [], needsBrowserSource: false, busy: false };
    this.look = this.lookNow();
    this.offline(this.status.problem!);
    store.onChange(() => this.stateChanged());
    void this.open();
  }

  stop() { this.stopped = true; clearTimeout(this.retry); clearTimeout(this.reread); clearTimeout(this.pageCheck); this.connection?.close(); }

  /** Somebody is looking at the OBS panel: do not make them wait for the next try. */
  async fresh(): Promise<ObsStatus> {
    if (this.connection && !this.status.busy) await this.enqueue(() => this.refresh(true)).catch(() => {});
    else if (!this.connection) {
      this.delay = this.opts.retryMs ?? RETRY_MS;
      // A try that was already going on may have started before the operator fixed the problem.
      const earlier = this.opening;
      await this.open();
      if (earlier && !this.connection) await this.open();
      // An answer from before the connection would overwrite the newer status on the page.
      if (this.connection) await this.queue;
    }
    return this.status;
  }

  private open(): Promise<void> {
    return this.opening ??= this.tryOnce().finally(() => { this.opening = null; });
  }
  private async tryOnce() {
    if (!this.opts.target || this.connection || this.stopped) return;
    clearTimeout(this.retry);
    try {
      const { url, password } = this.opts.target();
      const c = await connect(url, password, { events: EVENTS, onEvent: (type, d) => this.event(type, d), onClose: () => { this.connection = null; this.offline(PROBLEMS.closed); this.later(); } });
      if (this.stopped) return c.close();
      this.connection = c;
      this.delay = this.opts.retryMs ?? RETRY_MS;
      // OBS answers "not ready" while it is still loading its scenes.
      void this.enqueue(() => this.refresh(true)).catch(() => this.rereadSoon(2000));
      this.checkPagesSoon();
    } catch (err) {
      this.offline(err instanceof ObsError && err.why === 'password' ? PROBLEMS.password : PROBLEMS.closed);
      this.later();
    }
  }
  private later() {
    if (this.stopped) return;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => void this.open(), this.delay);
    this.retry.unref();
    this.delay = Math.min(MAX_RETRY_MS, this.delay * 2);
  }

  private event(type: string, d: Data) {
    if (type.startsWith('CurrentSceneCollectionChang')) this.collection++;
    if (type === 'CurrentProgramSceneChanged') {
      this.live = String(d.sceneName);
      this.liveChanges++;
      return this.update({ scene: sceneId(this.live) });
    }
    if (/^(Scene(Created|Removed|NameChanged)|Input(Created|Removed|NameChanged|SettingsChanged)|CurrentSceneCollectionChanged)$/.test(type)) this.rereadSoon(500);
  }
  private rereadSoon(ms: number) {
    if (this.stopped) return;
    clearTimeout(this.reread);
    this.reread = setTimeout(() => { if (this.connection) void this.enqueue(() => this.refresh(true)).catch(() => this.rereadSoon(5000)); }, ms);
    this.reread.unref();
  }

  /**
   * OBS that was open before this server shows an error page, and never tries the address again.
   * A page that is only reconnecting is back within this time, so it is not disturbed.
   */
  private checkPagesSoon() {
    clearTimeout(this.pageCheck);
    if (this.stopped) return;
    this.pageCheck = setTimeout(() => { if (this.connection) void this.enqueue(() => this.reloadLostPages()).catch(() => {}); }, this.opts.pageMs ?? PAGE_MS);
    this.pageCheck.unref();
  }
  private async reloadLostPages() {
    const { inputs, settings } = await inspect(this.call);
    for (const [inputName, path] of Object.entries(PATHS)) {
      const s = settings.get(inputName);
      // One with another address waits for the next Send.
      if (!inputs.get(inputName)?.startsWith('browser_source') || s?.url !== this.opts.base + path || this.opts.pages().has(path)) continue;
      // OBS closes these while their scene is off the screen, and loads them again by itself.
      if (s.shutdown && !(await this.call('GetSourceActive', { sourceName: inputName })).videoShowing) continue;
      await this.call('PressInputPropertiesButton', { inputName, propertyName: 'refreshnocache' });
      console.log(`Reloaded "${inputName}" in OBS, because its page was not connected.`);
    }
  }

  private update(patch: Partial<ObsStatus>) {
    const next = { ...this.status, ...patch };
    if (JSON.stringify(next) === JSON.stringify(this.status)) return;
    this.status = { ...next, seq: this.status.seq + 1 };
    if (!this.stopped) this.onStatus(this.status);
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const result = this.queue.then(() => { this.jobCollection = this.collection; return job(); });
    this.queue = result.catch(() => {});
    return result;
  }
  private call: Call = (type, data) => (this.collection !== this.jobCollection ? Promise.reject(new ObsError('OBS changed to another scene collection. Try again.')) : this.connection ? this.connection.call(type, data) : Promise.reject(new ObsError(this.status.problem ?? PROBLEMS.closed, 'closed')));

  /** Kept here while the file cannot be written, so OBS and the overlay still agree. */
  private unsaved: Memory | null = null;
  private memory() { return this.unsaved ?? loadMemory(this.opts.dir); }
  private remember(memory: Memory) {
    try { saveMemory(this.opts.dir, memory); this.unsaved = null; } catch (err) {
      this.unsaved = memory;
      console.warn('Could not save obs.json:', (err as Error).message);
    }
  }

  /** Lines that follow from the operator's choices alone. */
  private choices(memory: Memory): string[] {
    const { scenes } = this.store.state;
    return [
      ...(scenes.nextLayout !== scenes.layout ? [`Layout: ${LAYOUTS[scenes.nextLayout].label}`] : []),
      ...(['caster1', 'caster2', ...(scenes.nextLayout === 'faces' ? ['player1', 'player2'] as const : [])] as const).filter((k) => memory.chosen[k] !== memory.sent[k]).map((k) => cameraLine(SOURCES[k], memory.chosen[k])),
      ...(count(memory.chosen) !== scenes.casterCameras ? [`Number of caster cameras: ${count(memory.chosen)}`] : []),
    ];
  }

  private offline(problem: string) {
    const memory = this.memory();
    const { canvas, placed } = memory;
    const lines = this.choices(memory);
    if (memory.chosen.table !== memory.sent.table) lines.push(cameraLine(SOURCES.camera, memory.chosen.table));
    // OBS cannot be asked, so compare with where the app last put the cameras.
    if (canvas) for (const [scene, wants] of design(goalOf(this.store.state, this.opts.base, memory.sent))) for (const { source, rect } of wants) {
      const record = placed[`${scene} > ${source}`];
      if (!record || !rect || rect === 'page') continue;
      const target = transform(rect, canvas);
      if (!near(record.kept?.want ?? record.set, target)) lines.push(`Place of "${source}" in "${scene}"`);
    }
    this.update({ connected: false, problem, scene: null, chosen: memory.chosen, unsent: [...new Set(lines)], needsBrowserSource: false });
  }

  /** Reads OBS and tells the operators what changed. */
  private async refresh(cameras = false) {
    const changes = this.liveChanges;
    const snap = await inspect(this.call);
    if (cameras) { const list = await listCameras(this.call, snap); rememberNames(list); this.update({ cameras: list }); }
    // A change that was reported while OBS was being read is newer than what was read.
    if (this.liveChanges !== changes) snap.live = this.live;
    const memory = this.memory();
    const { state } = this.store;
    const next = plan(this.call, snap, goalOf(state, this.opts.base, memory.chosen, true), memory);
    const now = plan(this.call, snap, goalOf(state, this.opts.base, memory.sent), memory);
    const wrongMatch = this.wrongMatchScene(snap);
    this.update({
      connected: true, problem: null, scene: sceneId(snap.live),
      // The step by hand happens inside the match scene, so the first Send comes before it.
      needsBrowserSource: snap.needsBrowserSource && snap.scenes.has(SCENES.match.obs),
      chosen: { ...memory.chosen, table: memory.chosen.table ?? (String(snap.settings.get(SOURCES.camera)?.[snap.device] ?? '') || null) },
      unsent: [...new Set([
        ...this.choices(memory), ...next.build.map((s) => s.line), ...[...now.move, ...now.show].map((s) => s.line), ...now.moved.map((m) => `${m.name} was moved by hand`),
        snap.needsBrowserSource ? 'The pages, after you add the first Browser source by hand' : '', wrongMatch ? `The live scene should be "${wrongMatch}"` : '',
      ])].filter(Boolean),
    });
    return { snap, memory };
  }

  /** The two match scenes hold the camera in different places, so the live one has to fit the number of players. */
  private wrongMatchScene(snap: Snapshot): string | null {
    const right = matchScene(table(this.store.state).sides);
    return sceneId(snap.live) === 'match' && snap.live !== right && snap.scenes.has(right) ? right : null;
  }
  private addSceneSwitch(p: Plan, snap: Snapshot) {
    const sceneName = this.wrongMatchScene(snap);
    // Somebody at OBS may have left the match since the snapshot, and that choice wins.
    if (sceneName) p.move.push({ what: `switch to "${sceneName}"`, line: '', run: async () => {
      if (sceneId(String((await this.call('GetSceneList')).currentProgramSceneName)) === 'match') await this.call('SetCurrentProgramScene', { sceneName });
    } });
  }

  private lookNow() {
    const { layout, nextLayout, show, casterCameras } = this.store.state.scenes;
    return { camera: JSON.stringify([layout, nextLayout, show.card || show.logos]), casterCameras, multi: table(this.store.state).sides > 2, faces: layout === 'faces' };
  }
  /** Card, logos, players and Undo can change the camera place without a Send. */
  private stateChanged() {
    const look = this.lookNow();
    const [casters, sides, faces] = [look.casterCameras !== this.look.casterCameras, look.multi !== this.look.multi, look.faces !== this.look.faces];
    if (look.camera === this.look.camera && !casters && !sides) return;
    this.look = look;
    if (!this.connection) return this.offline(this.status.problem ?? PROBLEMS.closed);
    void this.enqueue(async () => { await this.follow({ casters, sides, faces }).catch(() => {}); await this.refresh(); }).catch(() => {});
  }
  /** Moves what the app placed itself to the layout on the stream. Adds nothing, and leaves alone what was moved by hand. */
  private async follow(changed: { casters?: boolean; sides?: boolean; faces?: boolean } = {}) {
    const memory = this.memory();
    // Nobody pressed Send or used Connect OBS with this version yet, so OBS stays exactly as it is.
    if (!memory.canvas) return;
    const snap = await inspect(this.call);
    const p = plan(this.call, snap, goalOf(this.store.state, this.opts.base, memory.sent), memory);
    if (changed.sides) this.addSceneSwitch(p, snap);
    try { await carryOut({ ...p, build: [], moved: [], show: p.show.filter((s) => (s.scene === SCENES.caster.obs ? changed.casters : changed.faces)), settle: () => {} }, 'keep'); } finally { this.remember(memory); }
  }

  /** Shows "busy" to every operator while a job runs, and the new status after it. */
  private job<T>(work: () => Promise<T>): Promise<T> {
    return this.enqueue(async () => {
      if (!this.connection) throw new ObsError(this.status.problem ?? PROBLEMS.closed, 'closed');
      this.update({ busy: true });
      try { return await work(); } finally {
        if (this.connection) await this.refresh(true).catch(() => this.rereadSoon(2000));
        this.update({ busy: false });
      }
    });
  }

  async send(moved: 'ask' | 'keep' | 'replace'): Promise<SendResult> {
    const asked = await this.job(async () => {
      const snap = await adopt(this.call, await inspect(this.call));
      rememberNames(await listCameras(this.call, snap));
      const memory = this.memory();
      const cameras = memory.chosen;
      const goal = goalOf(this.store.state, this.opts.base, cameras, true);
      const p = plan(this.call, snap, goal, memory);
      if (moved === 'ask' && p.moved.length) return p.moved.map((m) => m.name);
      this.addSceneSwitch(p, snap);
      try {
        await carryOut(p, moved === 'replace' ? 'replace' : 'keep');
        memory.sent = cameras;
      } catch (err) {
        this.remember(memory);
        await this.follow().catch(() => {}); // the overlay keeps its old layout, so the cameras go back too
        throw new ObsError(`${(err as Error).message} The overlay keeps its old layout.`, err instanceof ObsError ? err.why : 'step');
      }
      this.remember(memory);
      this.store.dispatch({ type: 'applyLayout', layout: goal.layout, casterCameras: goal.casterCameras });
      return null;
    });
    this.checkPagesSoon();
    return asked ? { moved: asked } : { status: this.status };
  }

  async showScene(id: SceneId): Promise<ObsStatus> {
    await this.job(async () => {
      const sceneName = id === 'match' ? matchScene(table(this.store.state).sides) : SCENES[id].obs;
      const { scenes } = await this.call('GetSceneList');
      if (!(scenes as Data[]).some((s) => s.sceneName === sceneName)) throw new ObsError(`"${sceneName}" is not in OBS yet. Press Send to OBS first.`);
      await this.call('SetCurrentProgramScene', { sceneName });
    });
    return this.status;
  }

  /** Returns an error for the operator, or null. OBS gets the cameras with the next Send. */
  async choose(body: any): Promise<string | null> {
    const now = this.memory().chosen;
    // A page from before the player cameras does not name them.
    const [tableId, caster1, caster2, player1, player2] = [body?.table, body?.caster1, body?.caster2, body?.player1 === undefined ? now.player1 : body.player1, body?.player2 === undefined ? now.player2 : body.player2].map(cameraId);
    if (tableId === undefined || caster1 === undefined || caster2 === undefined || player1 === undefined || player2 === undefined) return 'Invalid camera.';
    if (caster1 !== null && caster1 === caster2) return 'Choose two different caster cameras.';
    // These are in one scene, and OBS shows one camera in one place.
    const together = [tableId, player1, player2].filter((id) => id !== null);
    if (new Set(together).size < together.length) return 'Choose a different camera for the table and for each player.';
    return this.enqueue(async () => {
      const memory = this.memory();
      const known = [...this.status.cameras.map((c) => c.id), ...Object.values(this.status.chosen), null];
      if (this.connection && [tableId, caster1, caster2, player1, player2].some((id) => !known.includes(id))) return 'That camera is not connected any more.';
      this.remember({ ...memory, chosen: { table: tableId, caster1, caster2, player1, player2 } });
      if (this.connection) await this.refresh().catch(() => this.rereadSoon(2000));
      else {
        // With OBS open, the caster page waits for Send so that it never disagrees with the cameras.
        this.store.dispatch({ type: 'casterCameras', count: count({ caster2 }) });
        this.offline(this.status.problem ?? PROBLEMS.closed);
      }
      return null;
    });
  }
}
