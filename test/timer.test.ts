import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initialState, reduce, restore } from '../shared/game.ts';
import { clockText, newTimer, reduceTimer, timeLeft, timerFor, undoTimer } from '../shared/timer.ts';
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

test('a format brings its own length; a clock in use keeps its time, but Reset uses the new length', () => {
  assert.equal(timerFor(newTimer(50), 0, 35).left, 35 * MIN);
  const running = reduceTimer(newTimer(60), { type: 'timer', op: 'start' }, 0);
  const next = timerFor(running, 10 * MIN, 30);
  assert.equal(timeLeft(next, 10 * MIN), 50 * MIN);
  assert.equal(timeLeft(reduceTimer(next, { type: 'timer', op: 'reset' }, 0), 0), 30 * MIN);
  // A round that is over does not hold on to its 0:00.
  assert.equal(timeLeft(timerFor(running, 61 * MIN, 30), 61 * MIN), 30 * MIN);
  // An untimed top cut hides it too, but a wrong click does not cost the round its time.
  const cut = timerFor(running, 10 * MIN, 0);
  assert.deepEqual([cut.enabled, cut.byFormat], [false, true]);
  for (const back of [timerFor(cut, 11 * MIN, 60), undoTimer(cut, running, 11 * MIN)]) assert.deepEqual([back.enabled, timeLeft(back, 11 * MIN)], [true, 49 * MIN]);
  assert.equal(timeLeft(reduceTimer(cut, { type: 'timer', op: 'on' }, 11 * MIN), 11 * MIN), 60 * MIN);
});

test('an untimed format hides the timer until a timed one follows; the operator\'s own choice always stays', () => {
  const cut = timerFor(newTimer(50), 0, 0);
  assert.equal(cut.enabled, false);
  assert.equal(timerFor(cut, 0, 50).enabled, true);
  assert.equal(restore({ ...initialState(), timer: cut }).timer.byFormat, true);
  const off = reduceTimer(newTimer(50), { type: 'timer', op: 'off' }, 0);
  assert.equal(timerFor(timerFor(off, 0, 0), 0, 50).enabled, false);
  assert.equal(timerFor(reduceTimer(cut, { type: 'timer', op: 'off' }, 0), 0, 50).enabled, false);
});

test('Undo of a wrong game or format also puts its round time back', () => {
  const store = new Store(mkdtempSync(join(tmpdir(), 'timer-')));
  store.dispatch({ type: 'setGame', game: 'lorcana' });
  store.dispatch({ type: 'setFormat', format: 'top-cut' });
  assert.equal(store.state.timer.enabled, false);
  store.undo();
  assert.deepEqual([store.state.timer.enabled, store.state.timer.minutes], [true, 50]);
  store.dispatch({ type: 'timer', op: 'start' });
  store.dispatch({ type: 'setGame', game: 'one-piece' });
  const { endsAt } = store.state.timer;
  store.undo();
  assert.deepEqual([store.state.timer.minutes, store.state.timer.endsAt], [50, endsAt]);
  // Turned off after the wrong click: Undo does not turn it on again.
  store.dispatch({ type: 'setFormat', format: 'infinity' });
  store.dispatch({ type: 'timer', op: 'off' });
  store.undo();
  assert.equal(store.state.timer.enabled, false);
});

test('Undo takes back the score, not the clock; an update does not put a clock on the stream', () => {
  const store = new Store(mkdtempSync(join(tmpdir(), 'timer-')));
  store.dispatch({ type: 'score', game: 'riftbound', side: 0, delta: 1 });
  store.dispatch({ type: 'timer', op: 'start' });
  const { endsAt } = store.state.timer;
  store.undo();
  assert.equal(store.state.boards.riftbound.scores[0], 0);
  assert.equal(store.state.timer.endsAt, endsAt);
  assert.equal(store.canUndo, false);
  const { timer: _, ...old } = initialState();
  assert.equal(restore(old).timer.enabled, false);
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

test('two phones that press Half together halve the Life Points once', () => {
  let s = reduce(initialState(), { type: 'setGame', game: 'yugioh' });
  const half = { type: 'score', game: 'yugioh', side: 0, delta: -4000, from: 8000 } as const;
  s = reduce(reduce(s, half), half);
  assert.equal(s.boards.yugioh.scores[0], 4000);
  assert.equal(reduce(s, { ...half, delta: -2000, from: 4000 }).boards.yugioh.scores[0], 2000);
});
