import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initialState, reduce, restore } from '../shared/game.ts';
import { clockText, newTimer, reduceTimer, timeLeft, timerFor } from '../shared/timer.ts';
import { Store } from '../server/store.ts';

const MIN = 60_000;

test('timer: start, pause, add, reset and the end', () => {
  let t = reduceTimer(newTimer(50), { type: 'timer', op: 'start' }, 1000);
  assert.equal(timeLeft(t, 1000 + 10 * MIN), 40 * MIN);
  t = reduceTimer(t, { type: 'timer', op: 'add', minutes: 1 }, 1000 + 10 * MIN);
  t = reduceTimer(t, { type: 'timer', op: 'pause' }, 1000 + 10 * MIN);
  assert.equal(timeLeft(t, 9e12), 41 * MIN);
  t = reduceTimer(t, { type: 'timer', op: 'start' }, 0);
  assert.equal(timeLeft(t, 90 * MIN), 0);
  assert.equal(timeLeft(reduceTimer(t, { type: 'timer', op: 'reset' }, 0), 0), 50 * MIN);
});

test('timer: turned off it stops, and cannot be started', () => {
  const off = reduceTimer(reduceTimer(newTimer(), { type: 'timer', op: 'start' }, 0), { type: 'timer', op: 'off' }, 5 * MIN);
  assert.deepEqual([off.enabled, off.endsAt, off.left], [false, null, 45 * MIN]);
  assert.equal(reduceTimer(off, { type: 'timer', op: 'start' }, 0), off);
  assert.equal(restore({ ...initialState(), timer: off }).timer.enabled, false);
});

test('timer: nonsense lengths are refused', () => {
  const t = newTimer();
  for (const minutes of [0, -5, 1.5, NaN, 1e9, '10' as unknown as number]) assert.equal(reduceTimer(t, { type: 'timer', op: 'length', minutes }, 0), t);
});

test('timer text: rounds up, shows hours', () => {
  assert.deepEqual([0, 1, 61_000, 70 * MIN].map(clockText), ['0:00', '0:01', '1:01', '1:10:00']);
});

test('a format brings its own length, an untimed one turns the timer off, a clock in use is left alone', () => {
  assert.equal(timerFor(newTimer(50), 35).left, 35 * MIN);
  assert.equal(timerFor(newTimer(50), 0).enabled, false);
  const running = reduceTimer(newTimer(50), { type: 'timer', op: 'start' }, 0);
  assert.equal(timerFor(running, 0), running);
  let s = reduce(initialState(), { type: 'setGame', game: 'lorcana' });
  s = reduce(s, { type: 'setFormat', format: 'top-cut' });
  assert.equal(s.timer.enabled, false);
  // An operator who turned the timer off keeps it off.
  assert.equal(reduce(s, { type: 'setFormat', format: 'core' }).timer.enabled, false);
});

test('Undo takes back the score, not the clock; saves without a timer still open', () => {
  const store = new Store(mkdtempSync(join(tmpdir(), 'timer-')));
  store.dispatch({ type: 'score', game: 'riftbound', side: 0, delta: 1 });
  store.dispatch({ type: 'timer', op: 'start' });
  const { endsAt } = store.state.timer;
  store.undo();
  assert.equal(store.state.boards.riftbound.scores[0], 0);
  assert.equal(store.state.timer.endsAt, endsAt);
  assert.equal(store.canUndo, false);
  const { timer: _, ...old } = initialState();
  assert.equal(restore(old).timer.enabled, true);
  assert.equal(restore({ ...old, game: 'fab' }).timer.minutes, 55);
});

test('Yu-Gi-Oh counts in thousands, other games keep their limit', () => {
  let s = reduce(initialState(), { type: 'setGame', game: 'yugioh' });
  assert.equal(s.boards.yugioh.scores[0], 8000);
  s = reduce(s, { type: 'score', game: 'yugioh', side: 0, delta: -2500 });
  assert.equal(s.boards.yugioh.scores[0], 5500);
  assert.equal(restore(s).boards.yugioh.scores[0], 5500);
  s = reduce(s, { type: 'setGame', game: 'fab' });
  assert.equal(reduce(s, { type: 'score', game: 'fab', side: 0, delta: -2500 }), s);
});
