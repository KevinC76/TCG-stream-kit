import test from 'node:test';
import assert from 'node:assert/strict';
import { toggleColor } from '../shared/colors.ts';
import { FORMATS } from '../shared/formats.ts';
import { GAME_IDS, initialState, reduce, restore, table, type Action, type MatchState } from '../shared/game.ts';

const run = (...actions: Action[]) => actions.reduce(reduce, initialState());
const card = { id: 'x', name: 'Annie', image: '/img/card/riftbound/x' };

test('nilai awal tiap game', () => {
  const { boards } = initialState();
  assert.deepEqual(GAME_IDS.map((g) => [boards[g].scores[0], boards[g].players]), [[0, 2], [40, 2], [20, 2], [5, 2]]);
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
  const s = run({ type: 'setCard', slot: 'characters', seat: 0, card }, { type: 'score', game: 'riftbound', side: 0, delta: 8 }, { type: 'winGame', side: 0 });
  assert.deepEqual(s.gameWins, [1, 0, 0, 0]);
  assert.deepEqual(s.boards.riftbound.scores, [0, 0, 0, 0]);
  assert.equal(s.boards.riftbound.characters[0]?.name, 'Annie');
});

test('menang ronde mengosongkan game wins', () => {
  const s = run({ type: 'winGame', side: 1 }, { type: 'winGame', side: 1 }, { type: 'winRound', side: 1 });
  assert.deepEqual([s.gameWins, s.roundWins], [[0, 0, 0, 0], [0, 1, 0, 0]]);
});

test('Commander: life awal 40 dipakai saat reset', () => {
  const s = run({ type: 'setGame', game: 'mtg' }, { type: 'setNumber', field: 'start', value: 40 }, { type: 'resetScores' });
  assert.deepEqual(s.boards.mtg.scores, [40, 40, 40, 40]);
});

test('tukar sisi membawa semua milik pemain', () => {
  const s = run({ type: 'setName', seat: 0, name: 'Budi' }, { type: 'setCard', slot: 'battlefields', seat: 0, index: 2, card }, { type: 'score', game: 'riftbound', side: 0, delta: 3 }, { type: 'swapSides' });
  assert.equal(s.names[1], 'Budi');
  assert.equal(s.boards.riftbound.scores[1], 3);
  assert.equal(s.boards.riftbound.battlefields[1][2]?.name, 'Annie');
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

test('setiap format punya susunan yang sah', () => {
  for (const g of GAME_IDS) {
    assert.equal(new Set(FORMATS[g].map((f) => f.id)).size, FORMATS[g].length);
    for (const f of FORMATS[g]) {
      const s = run({ type: 'setGame', game: g }, { type: 'setFormat', format: f.id });
      const t = table(s);
      assert.equal(t.format.id, f.id);
      assert.equal(t.sides, f.team ? 2 : f.players);
      assert.equal(t.board.scores[t.sides - 1], f.start);
    }
  }
});

test('Commander: empat pemain mulai 40, pemain kelima ditolak', () => {
  const s = run({ type: 'setGame', game: 'mtg' }, { type: 'setFormat', format: 'commander' }, { type: 'score', game: 'mtg', side: 3, delta: -5 });
  assert.deepEqual(s.boards.mtg.scores, [40, 40, 40, 35]);
  assert.equal(reduce(s, { type: 'score', game: 'mtg', side: 4, delta: -5 }), s);
  assert.equal(reduce(s, { type: 'swapSides' }), s);
  assert.equal(reduce(s, { type: 'setNumber', field: 'players', value: 3 }).boards.mtg.players, 3);
});

test('2v2: skor milik tim, legend milik tiap pemain, tukar sisi per tim', () => {
  const s = run({ type: 'setFormat', format: '2v2' }, { type: 'setName', seat: 2, name: 'Tia' }, { type: 'setCard', slot: 'characters', seat: 3, card }, { type: 'score', game: 'riftbound', side: 1, delta: 4 }, { type: 'swapSides' });
  assert.deepEqual([s.boards.riftbound.scores[0], s.names[0], s.boards.riftbound.characters[1]?.name, s.boards.riftbound.target], [4, 'Tia', 'Annie', 11]);
  assert.equal(reduce(s, { type: 'score', game: 'riftbound', side: 2, delta: 1 }), s);
});

test('spotlight: tertutup, terbuka, dihilangkan', () => {
  const s = initialState();
  assert.equal(s.spotlight.mode, 'back');
  assert.equal(reduce(s, { type: 'spotlightMode', mode: 'show' }), s);
  const open = reduce(s, { type: 'spotlight', card });
  assert.equal(open.spotlight.mode, 'show');
  assert.equal(reduce(open, { type: 'spotlightMode', mode: 'back' }).spotlight.card?.name, 'Annie');
  assert.equal(reduce(open, { type: 'spotlightMode', mode: 'off' }).spotlight.mode, 'off');
});

test('state dari versi dua pemain tetap terbaca', () => {
  const s = restore({ game: 'fab', names: ['A', 'B'], gameWins: [1, 0], roundWins: [2, 1], winsNeeded: 2, spotlight: { card: null, visible: false },
    boards: { fab: { scores: [31, 12], start: 40, characters: [card, null], battlefields: [null, card] } } });
  assert.deepEqual([s.names.length, s.boards.fab.scores[1], s.boards.fab.characters[0]?.name, s.boards.fab.format, s.spotlight.mode, s.boards.fab.battlefields[1].map((c) => c?.name)], [4, 12, 'Annie', 'cc', 'back', ['Annie', undefined, undefined]]);
});

test('gambar yang diganti langsung dipakai kartu yang sedang tampil', () => {
  const s = run({ type: 'setCard', slot: 'characters', seat: 0, card }, { type: 'spotlight', card });
  const next = reduce(s, { type: 'refreshCard', game: 'riftbound', card: { ...card, image: '/img/uploads/baru.png' } });
  assert.equal(next.boards.riftbound.characters[0]?.image, '/img/uploads/baru.png');
  assert.equal(next.spotlight.card?.image, '/img/uploads/baru.png');
  assert.equal(reduce(s, { type: 'refreshCard', game: 'fab', card }), s);
});

test('tiga battlefield per pemain, slot keempat ditolak', () => {
  const set = (index: number): Action => ({ type: 'setCard', slot: 'battlefields', seat: 1, index, card });
  const s = run(set(0), set(1), set(2));
  assert.deepEqual(s.boards.riftbound.battlefields.map((f) => f.filter(Boolean).length), [0, 3, 0, 0]);
  assert.equal(reduce(s, set(3)), s);
});

test('filter warna: gabungan, dan pilihan yang berdiri sendiri', () => {
  assert.deepEqual(toggleColor('mtg', ['r'], 'g'), ['r', 'g']);
  assert.deepEqual(toggleColor('mtg', ['r', 'g'], 'c'), ['c']);
  assert.deepEqual(toggleColor('mtg', ['c'], 'w'), ['w']);
  assert.deepEqual(toggleColor('fab', ['red'], 'blue'), ['blue']);
  assert.deepEqual(toggleColor('fab', ['blue'], 'blue'), []);
});

test('logo: ditambah, tidak ganda, dihapus, dan logo versi lama tetap ada', () => {
  const s = run({ type: 'addLogo', url: '/img/uploads/a.png' }, { type: 'addLogo', url: '/img/uploads/b.png' }, { type: 'addLogo', url: '/img/uploads/a.png' }, { type: 'addLogo', url: 'https://luar.test/x.png' });
  assert.deepEqual(s.logos, ['/img/uploads/a.png', '/img/uploads/b.png']);
  assert.deepEqual(reduce(s, { type: 'removeLogo', url: '/img/uploads/a.png' }).logos, ['/img/uploads/b.png']);
  assert.deepEqual(restore({ game: 'fab', logo: '/img/uploads/lama.png' }).logos, ['/img/uploads/lama.png']);
  assert.deepEqual(restore({ game: 'fab', logo: null }).logos, []);
});

test('skor yang diketik untuk game lain ditolak', () => {
  const s = run({ type: 'setGame', game: 'mtg' });
  assert.equal(reduce(s, { type: 'setScore', game: 'fab', side: 0, value: 7 }), s);
  assert.equal(reduce(s, { type: 'setScore', game: 'mtg', side: 0, value: 7 }).boards.mtg.scores[0], 7);
});

test('game wins tidak pernah melebihi jumlah game yang dibutuhkan', () => {
  const s = run({ type: 'winGame', side: 0 }, { type: 'winGame', side: 0 }, { type: 'setNumber', field: 'winsNeeded', value: 1 });
  assert.equal(s.gameWins[0], 1);
});

test('kartu yang dihilangkan dari overlay tetap hilang di pertandingan baru', () => {
  assert.equal(run({ type: 'spotlightMode', mode: 'off' }, { type: 'newMatch' }).spotlight.mode, 'off');
  assert.equal(run({ type: 'spotlight', card }, { type: 'setGame', game: 'fab' }).spotlight.mode, 'back');
});

test('skor rusak di file lama diganti nilai awal', () => {
  assert.deepEqual(restore({ game: 'fab', boards: { fab: { scores: ['12', -4, 5000] } } }).boards.fab.scores, [40, 0, 999, 40]);
});
