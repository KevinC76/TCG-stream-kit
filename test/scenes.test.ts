import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialState, reduce, restore, type Action } from '../shared/game.ts';
import { backgroundOf, casterCamera, layoutFor, playerCamera, tableCamera } from '../shared/scenes.ts';

const run = (...actions: Action[]) => actions.reduce((s, a) => reduce(s, a), initialState());

test('a picked layout reaches the stream only when it is applied', () => {
  const picked = run({ type: 'pickLayout', layout: 'sides' });
  assert.deepEqual([picked.scenes.layout, picked.scenes.nextLayout], ['right', 'sides']);
  assert.equal(reduce(picked, { type: 'applyLayout' }).scenes.layout, 'sides');
});

test('Full camera falls back to Right column with 3-4 players', () => {
  assert.equal(layoutFor('full', 2), 'full');
  assert.equal(layoutFor('full', 4), 'right');
  assert.deepEqual([layoutFor('faces', 2), layoutFor('faces', 4)], ['faces', 'sides']);
  assert.deepEqual([playerCamera(0).x + playerCamera(0).width, playerCamera(1).x], [tableCamera('faces', 2, { card: true, logos: true }).x, 1600]);
  assert.deepEqual(tableCamera('full', 4, { card: true, logos: true }), { x: 0, y: 237, width: 1440, height: 594 });
});

test('cameras stay on the canvas and caster cameras do not overlap', () => {
  const inside = (r: { x: number; y: number; width: number; height: number }) => r.x >= 0 && r.y >= 0 && r.x + r.width <= 1920 && r.y + r.height <= 1080;
  for (const layout of ['right', 'full', 'sides', 'faces'] as const) for (const sides of [2, 3, 4]) for (const on of [true, false]) assert.ok(inside(tableCamera(layout, sides, { card: on, logos: on })));
  const [a, b] = [casterCamera(0, 2), casterCamera(1, 2)];
  assert.ok(inside(a) && inside(b) && inside(casterCamera(0, 1)) && a.x + a.width <= b.x);
});

test('backgrounds: one for all, one of their own, and back', () => {
  let s = run({ type: 'background', scene: 'all', background: { kind: 'theme' } }, { type: 'background', scene: 'caster', background: { kind: 'solid', color: '#112233' } });
  assert.equal(backgroundOf(s.scenes, 'match').kind, 'theme');
  assert.equal(backgroundOf(s.scenes, 'caster').kind, 'solid');
  assert.deepEqual(restore(s).scenes, s.scenes);
  s = reduce(s, { type: 'background', scene: 'caster', background: null });
  assert.equal(backgroundOf(s.scenes, 'caster').kind, 'theme');
});

test('backgrounds: outside pictures and broken colours are refused', () => {
  const s = initialState();
  for (const background of [{ kind: 'picture', url: 'https://example.com/a.png', dark: 50 }, { kind: 'picture', url: '/img/uploads/a.png', dark: 95 }, { kind: 'solid', color: 'red;}' }, { kind: 'video' }] as any[])
    assert.equal(reduce(s, { type: 'background', scene: 'all', background }), s);
  assert.equal(reduce(s, { type: 'background', scene: 'constructor' as any, background: { kind: 'theme' } }), s);
});

test('older saves open with the look they had', () => {
  const { scenes: _, ...old } = initialState();
  assert.deepEqual(restore(old).scenes, initialState().scenes);
});
