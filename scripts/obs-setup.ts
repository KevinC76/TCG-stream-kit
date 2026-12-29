/**
 * Builds the OBS scenes over OBS's built-in WebSocket server.
 *   npm run obs                          create the scenes, list the cameras
 *   npm run obs -- --camera "Logitech"   also choose the table camera
 *   npm run obs -- --ask                 ask which camera to use ("Connect OBS" does this)
 * Safe to run again: it only adds or updates the app's own scenes, never deletes anything, and never starts a stream.
 */
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { readJson } from '../server/files.ts';
import { ObsError, SOURCES, carryOut, connect, goalOf, inspect, listCameras, loadMemory, obsTarget, plan, rememberNames, saveMemory, type Call } from '../server/obs.ts';
import { initialState, restore } from '../shared/game.ts';
import { SCENES } from '../shared/scenes.ts';

/** Uses the layout that is on the stream now, and keeps everything that was moved by hand. */
export async function setup(call: Call, options: { base: string; dir: string; camera?: string }) {
  const { base, dir } = options;
  let state = initialState();
  try { state = restore(readJson(join(dir, 'state.json'), {}, false)); } catch { /* the server has not saved anything yet */ }
  const update = async () => {
    const [snap, memory] = [await inspect(call), loadMemory(dir)];
    const p = plan(call, snap, goalOf(state, base, memory.chosen), memory);
    try { await carryOut(p, 'keep'); memory.sent = memory.chosen; } finally { saveMemory(dir, memory); }
    return p.added;
  };
  const added = await update();
  let snap = await inspect(call);
  const cameras = await listCameras(call, snap);
  rememberNames(cameras);
  if (options.camera) {
    const wanted = options.camera.toLowerCase();
    const exact = cameras.filter((c) => c.name.toLowerCase() === wanted);
    const match = exact.length ? exact : cameras.filter((c) => c.name.toLowerCase().includes(wanted));
    if (match.length !== 1) throw new ObsError(`${match.length ? 'Several cameras match' : 'No camera matches'} "${options.camera}". Cameras: ${cameras.map((c) => c.name).join(', ') || 'none'}`);
    const memory = loadMemory(dir);
    saveMemory(dir, { ...memory, chosen: { ...memory.chosen, table: match[0].id } });
    await update();
    snap = await inspect(call);
  }
  const current = snap.settings.get(SOURCES.camera)?.[snap.device];
  return { added, cameras: cameras.map((c) => c.name), chosen: cameras.find((c) => c.id === current)?.name ?? null, byHand: snap.needsBrowserSource, width: snap.width, height: snap.height };
}

async function main() {
  const at = process.argv.indexOf('--camera');
  const camera = at > 0 ? process.argv[at + 1] : undefined;
  if (at > 0 && !camera) throw new ObsError('Write the camera name after --camera, for example: npm run obs -- --camera "Logitech"');
  const ask = process.argv.includes('--ask');
  const question = async (text: string) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try { return (await rl.question(text)).trim(); } finally { rl.close(); }
  };
  const target = obsTarget();
  if (!target) throw new ObsError('The connection to OBS is turned off (OBS_PORT=0).');
  const dir = process.env.OVERLAY_DATA ?? join(import.meta.dirname, '..', 'data');
  const base = `http://localhost:${process.env.PORT ?? 3000}`;
  const { call, close } = await connect(target().url, target().password);
  try {
    let r = await setup(call, { base, dir, camera });
    console.log(r.added.length ? `Added to OBS:\n${r.added.map((a) => `  ${a}`).join('\n')}` : 'OBS already has every scene and source.');
    console.log(`Canvas: ${r.width}x${r.height}`);
    if (r.byHand) console.log(`One step to do by hand on macOS:
  1. In OBS, select the scene "${SCENES.match.obs}".
  2. Under Sources, click + > Browser, name it exactly "${SOURCES.overlay}", then click OK twice.
  3. ${ask ? 'Come back to this window.' : 'Run this command again. It fills in the rest.'}`);
    while (ask && r.byHand) {
      await question('\nPress Enter when you have done this. ');
      r = await setup(call, { base, dir, camera });
      if (r.byHand) console.log('The Browser source is not there yet. Check the steps above.');
    }
    if (ask && !camera && r.cameras.length) {
      console.log(`\nWhich camera points at the table?\n${r.cameras.map((c, i) => `  ${i + 1}. ${c}${c === r.chosen ? ' (in use now)' : ''}`).join('\n')}`);
      for (;;) {
        const answer = await question(`Type the number, then press Enter${r.chosen ? ' (only Enter keeps the current one)' : ''}: `);
        if (!answer && r.chosen) break;
        const name = r.cameras[Number(answer) - 1];
        if (name) { r = await setup(call, { base, dir, camera: name }); break; }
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
