/**
 * Builds the OBS scenes over OBS's built-in WebSocket server.
 *   npm run obs                          create the scenes, list the cameras
 *   npm run obs -- --camera "Logitech"   also choose the table camera
 *   npm run obs -- --ask                 ask which camera to use ("Connect OBS" does this)
 * Safe to run again: it only adds what is missing, never deletes anything, and never starts a stream.
 */
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { readJson } from '../server/files.ts';

export const SCENES = { match: 'TCG Match', multi: 'TCG Match (3-4 players)', soon: 'TCG Starting Soon', pause: 'TCG Break' };
export const SOURCES = { overlay: 'TCG Overlay', camera: 'TCG Table Camera', backdrop: 'TCG Backdrop', soon: 'TCG Starting Text', pause: 'TCG Break Text' };

type Data = Record<string, any>;
type Call = (requestType: string, requestData?: Data) => Promise<Data>;
export class ObsError extends Error {}

const sha = (s: string) => createHash('sha256').update(s).digest('base64');
const HELP = `Could not connect to OBS. In OBS:
  1. Open Tools > WebSocket Server Settings.
  2. Check "Enable WebSocket server", then click OK.
  3. Try again.`;

/** Connects and signs in. Message numbers: 0 hello, 1 identify, 2 identified, 6 request, 7 response. */
export async function connect(url: string, password: string): Promise<{ call: Call; close: () => void }> {
  const ws = new WebSocket(url);
  const waiting = new Map<string, { resolve: (d: Data) => void; reject: (e: Error) => void }>();
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { ws.close(); reject(new ObsError(HELP)); }, 5000);
    const end = (error?: Error) => { clearTimeout(timer); if (error) reject(error); else resolve(); };
    ws.onerror = () => end(new ObsError(HELP));
    ws.onclose = (e) => {
      const error = new ObsError(e.code === 4009 ? 'OBS refused the password. Set OBS_PASSWORD to the one in Tools > WebSocket Server Settings > Show Connect Info.' : 'OBS closed the connection.');
      end(error);
      for (const w of waiting.values()) w.reject(error);
      waiting.clear();
    };
    ws.onmessage = (e) => {
      const { op, d } = JSON.parse(String(e.data)) as { op: number; d: Data };
      if (op === 0) {
        const auth = d.authentication;
        ws.send(JSON.stringify({ op: 1, d: { rpcVersion: 1, eventSubscriptions: 0, ...(auth && { authentication: sha(sha(password + auth.salt) + auth.challenge) }) } }));
      }
      if (op === 2) end();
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
    const requestId = String(++id);
    waiting.set(requestId, { resolve, reject });
    ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
  });
  return { call, close: () => ws.close() };
}

export async function setup(call: Call, options: { overlayUrl: string; camera?: string }) {
  const { baseWidth: width, baseHeight: height } = await call('GetVideoSettings');
  const kinds = (await call('GetInputKindList', { unversioned: false })).inputKinds as string[];
  const kind = (...wanted: RegExp[]) => {
    const found = wanted.map((w) => kinds.find((k) => w.test(k))).find(Boolean);
    if (!found) throw new ObsError(`This OBS has no source type like ${wanted[0].source}.`);
    return found;
  };
  const scenes = new Set((await call('GetSceneList')).scenes.map((s: Data) => s.sceneName));
  const existing = (await call('GetInputList')).inputs as Data[];
  const inputs = new Set(existing.map((i) => i.inputName));
  const added: string[] = [];
  const full = { positionX: 0, positionY: 0, alignment: 5, boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsAlignment: 0, boundsWidth: width, boundsHeight: height };
  // As wide as the player bars. The bars and battlefields sit in the dark space below, so nothing hides the table.
  const table = { positionX: 0, positionY: 0, alignment: 5, boundsType: 'OBS_BOUNDS_SCALE_OUTER', boundsAlignment: 0, boundsWidth: width * 0.75, boundsHeight: height * 0.75, cropToBounds: true };
  // With 3-4 players there are bars above and below. This is the space between them, battlefields included.
  const between = { ...table, positionY: height * (237 / 1080), boundsHeight: height * (594 / 1080) };
  // OBS colours are ABGR: this is #14171c, the overlay's own dark tone.
  const dark = { color: 0xff1c1714, width, height };
  const centre = { positionX: width / 2, positionY: height / 2, alignment: 0 };

  const scene = async (sceneName: string) => {
    if (scenes.has(sceneName)) return;
    await call('CreateScene', { sceneName });
    added.push(sceneName);
  };
  /** Position is only set when an item is added, so anything moved by hand stays where it is. */
  const place = async (sceneName: string, inputName: string, inputKind: string, inputSettings: Data, sceneItemTransform: Data) => {
    const items = (await call('GetSceneItemList', { sceneName })).sceneItems as Data[];
    if (items.some((i) => i.sourceName === inputName)) return null;
    const { sceneItemId } = inputs.has(inputName)
      ? await call('CreateSceneItem', { sceneName, sourceName: inputName })
      : await call('CreateInput', { sceneName, inputName, inputKind, inputSettings });
    inputs.add(inputName);
    await call('SetSceneItemTransform', { sceneName, sceneItemId, sceneItemTransform });
    added.push(`${sceneName} > ${inputName}`);
    return sceneItemId as number;
  };

  const browser = { url: options.overlayUrl, width: 1920, height: 1080, fps_custom: true, fps: 30, shutdown: false, restart_when_active: false };
  const text = kind(/^text_gdiplus/, /^text_ft2_source/);
  const camera = kind(/^macos-avcapture$/, /^av_capture_input/, /^dshow_input/, /^v4l2_input/);
  const words = (value: string) => ({ text: value, font: { face: text.startsWith('text_gdiplus') ? 'Arial' : 'Helvetica Neue', style: 'Bold', size: Math.round(height / 9), flags: 1 } });

  await scene(SCENES.match);
  // Later items sit on top, so the overlay goes last.
  const backdrop = await place(SCENES.match, SOURCES.backdrop, kind(/^color_source/), dark, full);
  await place(SCENES.match, SOURCES.camera, camera, {}, table);
  if (backdrop !== null) {
    // Scenes made before the backdrop existed had a full-screen camera: put the backdrop behind it and resize.
    await call('SetSceneItemIndex', { sceneName: SCENES.match, sceneItemId: backdrop, sceneItemIndex: 0 });
    const { sceneItemId } = await call('GetSceneItemId', { sceneName: SCENES.match, sourceName: SOURCES.camera });
    await call('SetSceneItemTransform', { sceneName: SCENES.match, sceneItemId, sceneItemTransform: table });
  }
  // On macOS, OBS starts its browser engine on whichever thread asks first. Over WebSocket that is the
  // wrong one: pages stay blank and OBS crashes. So the first Browser source has to be added by hand.
  const byHand = camera.startsWith('macos') || camera.startsWith('av_capture') ? !existing.some((i) => String(i.inputKind).startsWith('browser_source')) : false;
  if (!byHand) {
    await place(SCENES.match, SOURCES.overlay, kind(/^browser_source/), browser, full);
    const { url } = (await call('GetInputSettings', { inputName: SOURCES.overlay })).inputSettings;
    if (url !== options.overlayUrl) {
      // Added by hand, or the address changed: fill in everything, then fit it to the canvas on top.
      await call('SetInputSettings', { inputName: SOURCES.overlay, inputSettings: browser, overlay: true });
      const items = (await call('GetSceneItemList', { sceneName: SCENES.match })).sceneItems as Data[];
      const { sceneItemId } = items.find((i) => i.sourceName === SOURCES.overlay)!;
      await call('SetSceneItemTransform', { sceneName: SCENES.match, sceneItemId, sceneItemTransform: full });
      await call('SetSceneItemIndex', { sceneName: SCENES.match, sceneItemId, sceneItemIndex: items.length - 1 });
    }
  }
  await scene(SCENES.multi);
  await place(SCENES.multi, SOURCES.backdrop, kind(/^color_source/), dark, full);
  await place(SCENES.multi, SOURCES.camera, camera, {}, between);
  if (!byHand) await place(SCENES.multi, SOURCES.overlay, kind(/^browser_source/), browser, full);
  for (const [name, source, line] of [[SCENES.soon, SOURCES.soon, 'Starting soon'], [SCENES.pause, SOURCES.pause, 'Be right back']]) {
    await scene(name);
    await place(name, SOURCES.backdrop, kind(/^color_source/), dark, full);
    await place(name, source, text, words(line), centre);
  }

  const property = camera.startsWith('dshow') ? 'video_device_id' : camera.startsWith('v4l2') ? 'device_id' : 'device';
  const cameras = ((await call('GetInputPropertiesListPropertyItems', { inputName: SOURCES.camera, propertyName: property })).propertyItems as Data[])
    .filter((c) => c.itemValue && c.itemEnabled !== false).map((c) => ({ name: String(c.itemName), value: c.itemValue }));
  let chosen: string | null = null;
  if (options.camera) {
    const wanted = options.camera.toLowerCase();
    const exact = cameras.filter((c) => c.name.toLowerCase() === wanted);
    const match = exact.length ? exact : cameras.filter((c) => c.name.toLowerCase().includes(wanted));
    if (match.length !== 1) throw new ObsError(`${match.length ? 'Several cameras match' : 'No camera matches'} "${options.camera}". Cameras: ${cameras.map((c) => c.name).join(', ') || 'none'}`);
    await call('SetInputSettings', { inputName: SOURCES.camera, inputSettings: { [property]: match[0].value, ...(property === 'device' && { device_name: match[0].name }) }, overlay: true });
    chosen = match[0].name;
  } else {
    const current = (await call('GetInputSettings', { inputName: SOURCES.camera })).inputSettings[property];
    chosen = cameras.find((c) => c.value === current)?.name ?? null;
  }
  return { added, cameras: cameras.map((c) => c.name), chosen, byHand, width, height };
}

/** OBS keeps its own WebSocket password on this computer, so nobody has to type it. */
function savedPassword() {
  const base = process.platform === 'win32' ? process.env.APPDATA ?? '' : process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support') : join(homedir(), '.config');
  return readObsConfig(join(base, 'obs-studio', 'plugin_config', 'obs-websocket', 'config.json'));
}
const readObsConfig = (file: string) => {
  const c = readJson<Data>(file, {}, false);
  return { password: String(c.server_password ?? ''), port: Number(c.server_port) || 4455 };
};

async function main() {
  const at = process.argv.indexOf('--camera');
  const camera = at > 0 ? process.argv[at + 1] : undefined;
  if (at > 0 && !camera) throw new ObsError('Write the camera name after --camera, for example: npm run obs -- --camera "Logitech"');
  const ask = process.argv.includes('--ask');
  const question = async (text: string) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try { return (await rl.question(text)).trim(); } finally { rl.close(); }
  };
  const saved = savedPassword();
  const base = `http://localhost:${process.env.PORT ?? 3000}`;
  const { call, close } = await connect(`ws://127.0.0.1:${process.env.OBS_PORT ?? saved.port}`, process.env.OBS_PASSWORD ?? saved.password);
  try {
    const overlayUrl = `${base}/overlay`;
    let r = await setup(call, { overlayUrl, camera });
    console.log(r.added.length ? `Added to OBS:\n${r.added.map((a) => `  ${a}`).join('\n')}` : 'OBS already has every scene and source.');
    console.log(`Canvas: ${r.width}x${r.height}`);
    if (r.byHand) console.log(`One step to do by hand on macOS:
  1. In OBS, select the scene "${SCENES.match}".
  2. Under Sources, click + > Browser, name it exactly "${SOURCES.overlay}", then click OK twice.
  3. ${ask ? 'Come back to this window.' : 'Run this command again. It fills in the rest.'}`);
    while (ask && r.byHand) {
      await question('\nPress Enter when you have done this. ');
      r = await setup(call, { overlayUrl, camera });
      if (r.byHand) console.log('The Browser source is not there yet. Check the steps above.');
    }
    if (ask && !camera && r.cameras.length) {
      console.log(`\nWhich camera points at the table?\n${r.cameras.map((c, i) => `  ${i + 1}. ${c}${c === r.chosen ? ' (in use now)' : ''}`).join('\n')}`);
      for (;;) {
        const answer = await question(`Type the number, then press Enter${r.chosen ? ' (only Enter keeps the current one)' : ''}: `);
        if (!answer && r.chosen) break;
        const name = r.cameras[Number(answer) - 1];
        if (name) { r = await setup(call, { overlayUrl, camera: name }); break; }
        console.log(`Type a number from 1 to ${r.cameras.length}.`);
      }
    }
    if (r.chosen) console.log(`Table camera: ${r.chosen}`);
    else if (r.cameras.length) console.log(`No table camera chosen yet. Run: npm run obs -- --camera "NAME"\nCameras: ${r.cameras.join(', ')}`);
    else console.log('OBS sees no camera. Connect one and allow camera access for OBS, then run this again.');
    if (!(await fetch(`${base}/api/info`).then((x) => x.ok, () => false))) console.log(`The scoreboard server is not running at ${base}, so the overlay stays empty until you start it.`);
    else if (ask) console.log('\nDone. OBS is ready. You can close this window.');
  } finally { close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main().catch((err) => { console.error(err instanceof ObsError ? err.message : err); process.exitCode = 1; });
