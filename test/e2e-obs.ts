/** Browser test of Send to OBS from the page to a stand-in for OBS, the way a new Mac user meets it. */
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { MAC, PASSWORD, fakeObs } from './fake-obs.ts';
import { PIN, startKit, step } from './e2e-kit.ts';

let closeObs = () => {};
const obs = await fakeObs({ after: (fn) => { closeObs = fn; } }, MAC);
const kit = await startKit(2, undefined, { OBS_PORT: String(obs.port), OBS_PASSWORD: PASSWORD });
try {
  const [op, overlay] = await Promise.all([kit.open('/control', 1280, 900), kit.open('/overlay', 1920, 1080)]);
  await op.getByLabel('PIN').fill(PIN);
  await op.getByRole('button', { name: 'Sign in' }).click();
  await op.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Stream' }).click();
  const send = op.getByRole('button', { name: 'Send to OBS' });
  await op.getByText('The cameras appear here after').waitFor();
  assert.equal(obs.changes.length, 0, 'connecting alone changes nothing in OBS');
  await send.click();
  await op.getByText('only the first time on a Mac').waitFor();
  assert.ok(obs.scenes.has('TCG Match'), 'the scene from the steps exists');
  assert.equal(await op.getByRole('alert').count(), 0);
  await op.screenshot({ path: join(kit.shots, 'obs-first.png'), fullPage: true });
  step('first Send on a new Mac: the scenes are there before the step by hand');

  await op.getByRole('button', { name: 'I added it' }).click();
  await op.getByRole('alert').filter({ hasText: 'TCG Overlay' }).waitFor();
  obs.inputs.set('TCG Overlay', { kind: 'browser_source', settings: { url: 'https://obsproject.com', width: 800, height: 600 } });
  obs.add('TCG Match', 'TCG Overlay');
  await op.getByRole('button', { name: 'I added it' }).click();
  await op.getByText('OBS has the newest version').waitFor();
  for (const [name, path] of [['TCG Overlay', '/overlay'], ['TCG Caster Page', '/caster'], ['TCG Waiting Page', '/waiting'], ['TCG Background', '/background/match']]) assert.equal(obs.inputs.get(name)?.settings.url, kit.base + path);
  assert.equal(obs.inputs.get('TCG Overlay')!.settings.width, 1920);
  assert.deepEqual(obs.names('TCG Match'), ['TCG Background', 'TCG Table Camera', 'TCG Overlay']);
  step('after the step by hand every page and scene is in place');

  await op.getByLabel('Table camera').selectOption({ label: 'Logitech C920' });
  // The answer about this camera comes after the news about the layout, and must not hide it.
  let late = () => {};
  await op.route('**/api/obs/cameras', async (route) => { const response = await route.fetch(); await new Promise<void>((go) => { late = go; }); await route.fulfill({ response }); });
  await op.getByLabel('Caster camera 1').selectOption({ label: 'FaceTime' });
  await op.getByText('Caster Camera 1: FaceTime').waitFor();
  await op.getByRole('radio', { name: 'Two sides' }).click({ force: true });
  await op.getByText('Layout: Two sides').waitFor();
  const answered = op.waitForResponse('**/api/obs/cameras');
  late();
  await answered;
  await op.waitForTimeout(100);
  assert.ok(await op.getByText('Layout: Two sides').isVisible());
  await op.unroute('**/api/obs/cameras');
  assert.equal(await overlay.locator('.ov[data-layout=right]').count(), 1);
  await send.click();
  await overlay.locator('.ov[data-layout=sides]').waitFor();
  await op.getByText('OBS has the newest version').waitFor();
  assert.equal(obs.inputs.get('TCG Table Camera')!.settings.device, 'c920');
  assert.deepEqual(obs.place('TCG Match', 'TCG Table Camera').map((n) => Math.round(n)), [320, 1280, 180, 720]);
  step('cameras and another layout reach OBS and the overlay together');

  await op.getByRole('group', { name: 'Scenes' }).getByRole('button', { name: 'Caster' }).click();
  await op.locator('.live', { hasText: 'On stream: Caster' }).waitFor();
  assert.equal(obs.fake.live, 'TCG Caster');
  obs.fake.live = 'Scene';
  obs.event('CurrentProgramSceneChanged', { sceneName: 'Scene' });
  await op.locator('.live', { hasText: 'your own scene' }).waitFor();
  assert.deepEqual(obs.names('Scene'), [], 'the scene of the user is untouched');
  obs.item('TCG Match', 'TCG Table Camera').sceneItemTransform.positionX += 200;
  await op.getByRole('radio', { name: 'Right column' }).click({ force: true });
  await op.getByText('Layout: Right column').waitFor();
  await send.click();
  await op.getByRole('dialog', { name: 'You moved things in OBS' }).getByText('TCG Table Camera').waitFor();
  await op.getByRole('button', { name: 'Use the layout' }).click();
  await overlay.locator('.ov[data-layout=right]').waitFor();
  assert.deepEqual(obs.place('TCG Match', 'TCG Table Camera').map((n) => Math.round(n)), [0, 1440, 0, 810]);
  step('switching scenes from the page, and a camera that was dragged by hand');

  assert.ok(!(await op.content()).includes(PASSWORD));
  assert.deepEqual(kit.errors, []);
  step('no JavaScript errors, and the OBS password is not on the page');
} finally {
  await kit.close();
  closeObs();
}
