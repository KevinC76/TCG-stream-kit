import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, reduce, type Action, type MatchState } from '../shared/game.ts';

const run = (...actions: Action[]) => actions.reduce(reduce, initialState());
const card = { id: 'x', name: 'Annie', image: '/img/card/riftbound/x' };

test('nilai awal tiap game', () => {
  const { boards } = initialState();
  assert.deepEqual(boards.riftbound.scores, [0, 0]);
  assert.deepEqual(boards.fab.scores, [40, 40]);
  assert.deepEqual(boards.mtg.scores, [20, 20]);
  assert.deepEqual(boards['duel-masters'].scores, [5, 5]);
});

test('skor game yang tidak aktif diabaikan', () => {
  const s = initialState();
  assert.equal(reduce(s, { type: 'score', game: 'fab', side: 0, delta: -1 }), s);
});

test('skor tidak pernah negatif dan delta aneh ditolak', () => {
  assert.equal(run({ type: 'score', game: 'riftbound', side: 0, delta: -1 }).boards.riftbound.scores[0], 0);
  const s = initialState();
  for (const delta of [NaN, 1.5, 9999, '1' as any]) assert.equal(reduce(s, { type: 'score', game: 'riftbound', side: 0, delta }), s);
  assert.equal(reduce(s, { type: 'score', game: 'riftbound', side: 5 as any, delta: 1 }), s);
});

test('menang game mereset skor, legend tetap', () => {
  const s = run({ type: 'setCard', slot: 'characters', side: 0, card }, { type: 'score', game: 'riftbound', side: 0, delta: 8 }, { type: 'winGame', side: 0 });
  assert.deepEqual(s.gameWins, [1, 0]);
  assert.deepEqual(s.boards.riftbound.scores, [0, 0]);
  assert.equal(s.boards.riftbound.characters[0]?.name, 'Annie');
});

test('menang ronde mengosongkan game wins', () => {
  const s = run({ type: 'winGame', side: 1 }, { type: 'winGame', side: 1 }, { type: 'winRound', side: 1 });
  assert.deepEqual([s.gameWins, s.roundWins], [[0, 0], [0, 1]]);
});

test('Commander: life awal 40 dipakai saat reset', () => {
  const s = run({ type: 'setGame', game: 'mtg' }, { type: 'setNumber', field: 'start', value: 40 }, { type: 'resetScores' });
  assert.deepEqual(s.boards.mtg.scores, [40, 40]);
});

test('tukar sisi membawa semua milik pemain', () => {
  const s = run({ type: 'setName', side: 0, name: 'Budi' }, { type: 'setCard', slot: 'battlefields', side: 0, card }, { type: 'score', game: 'riftbound', side: 0, delta: 3 }, { type: 'swapSides' });
  assert.equal(s.names[1], 'Budi');
  assert.equal(s.boards.riftbound.scores[1], 3);
  assert.equal(s.boards.riftbound.battlefields[1]?.name, 'Annie');
});

test('gambar dari luar server ditolak', () => {
  for (const image of ['https://evil.test/a.png', '/img/../state.json', 'javascript:1'])
    assert.equal(run({ type: 'spotlight', card: { ...card, image } }).spotlight.card?.image, null);
});

test('aksi tak dikenal tidak mengubah state', () => {
  const s: MatchState = initialState();
  assert.equal(reduce(s, { type: 'hapus' } as any), s);
  assert.equal(reduce(s, { type: 'setText', field: 'boards', value: 'x' } as any), s);
});
