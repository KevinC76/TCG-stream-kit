import test from 'node:test';
import assert from 'node:assert/strict';
import { toggleColor } from '../shared/colors.ts';
import { FORMATS } from '../shared/formats.ts';
import { GAME_IDS, initialState, reduce, restore, table, type Action, type MatchState } from '../shared/game.ts';

const run = (...actions: Action[]) => actions.reduce((s, a) => reduce(s, a), initialState());
const card = { id: 'x', name: 'Annie', image: '/img/card/riftbound/x' };

test('starting values for each game', () => {
  const { boards } = initialState();
  assert.deepEqual(GAME_IDS.map((g) => [boards[g].scores[0], boards[g].players]), [[0, 2], [40, 2], [20, 2], [5, 2], [6, 2], [5, 2], [6, 2], [0, 2], [0, 2], [8000, 2]]);
});

test('scores for an inactive game are ignored', () => {
  const s = initialState();
  assert.equal(reduce(s, { type: 'score', game: 'fab', side: 0, delta: -1 }), s);
});

test('scores never go negative and odd deltas are refused', () => {
  assert.equal(run({ type: 'score', game: 'riftbound', side: 0, delta: -1 }).boards.riftbound.scores[0], 0);
  const s = initialState();
  for (const delta of [NaN, 1.5, 9999, '1' as any]) assert.equal(reduce(s, { type: 'score', game: 'riftbound', side: 0, delta }), s);
  assert.equal(reduce(s, { type: 'score', game: 'riftbound', side: 5 as any, delta: 1 }), s);
});

test('winning a game resets the score and keeps the legend', () => {
  const s = run({ type: 'setCard', slot: 'characters', seat: 0, card }, { type: 'score', game: 'riftbound', side: 0, delta: 8 }, { type: 'winGame', side: 0 });
  assert.deepEqual(s.gameWins, [1, 0, 0, 0]);
  assert.deepEqual(s.boards.riftbound.scores, [0, 0, 0, 0]);
  assert.equal(s.boards.riftbound.characters[0]?.name, 'Annie');
});

test('winning a round clears game wins', () => {
  const s = run({ type: 'winGame', side: 1 }, { type: 'winGame', side: 1 }, { type: 'winRound', side: 1 });
  assert.deepEqual([s.gameWins, s.roundWins], [[0, 0, 0, 0], [0, 1, 0, 0]]);
});

test('Commander: reset uses the starting life of 40', () => {
  const s = run({ type: 'setGame', game: 'mtg' }, { type: 'setNumber', field: 'start', value: 40 }, { type: 'resetScores' });
  assert.deepEqual(s.boards.mtg.scores, [40, 40, 40, 40]);
});

test('swapping sides moves everything a player owns', () => {
  const s = run({ type: 'setName', seat: 0, name: 'Budi' }, { type: 'setCard', slot: 'battlefields', seat: 0, index: 2, card }, { type: 'score', game: 'riftbound', side: 0, delta: 3 }, { type: 'swapSides' });
  assert.equal(s.names[1], 'Budi');
  assert.equal(s.boards.riftbound.scores[1], 3);
  assert.equal(s.boards.riftbound.battlefields[1][2]?.name, 'Annie');
});

test('images from outside the server are refused', () => {
  for (const image of ['https://evil.test/a.png', '/img/../state.json', 'javascript:1'])
    assert.equal(run({ type: 'spotlight', card: { ...card, image } }).spotlight.card?.image, null);
});

test('unknown actions do not change the state', () => {
  const s: MatchState = initialState();
  assert.equal(reduce(s, { type: 'hapus' } as any), s);
  assert.equal(reduce(s, { type: 'setText', field: 'boards', value: 'x' } as any), s);
});

test('every format has a valid layout', () => {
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

test('Commander: four players start at 40, a fifth is refused', () => {
  const s = run({ type: 'setGame', game: 'mtg' }, { type: 'setFormat', format: 'commander' }, { type: 'score', game: 'mtg', side: 3, delta: -5 });
  assert.deepEqual(s.boards.mtg.scores, [40, 40, 40, 35]);
  assert.equal(reduce(s, { type: 'score', game: 'mtg', side: 4, delta: -5 }), s);
  assert.equal(reduce(s, { type: 'swapSides' }), s);
  assert.equal(reduce(s, { type: 'setNumber', field: 'players', value: 3 }).boards.mtg.players, 3);
});

test('2v2: teams share a score, each player has a legend, sides swap by team', () => {
  const s = run({ type: 'setFormat', format: '2v2' }, { type: 'setName', seat: 2, name: 'Tia' }, { type: 'setCard', slot: 'characters', seat: 3, card }, { type: 'score', game: 'riftbound', side: 1, delta: 4 }, { type: 'swapSides' });
  assert.deepEqual([s.boards.riftbound.scores[0], s.names[0], s.boards.riftbound.characters[1]?.name, s.boards.riftbound.target], [4, 'Tia', 'Annie', 11]);
  assert.equal(reduce(s, { type: 'score', game: 'riftbound', side: 2, delta: 1 }), s);
});

test('spotlight: face down and face up only', () => {
  const s = initialState();
  assert.equal(s.spotlight.mode, 'back');
  assert.equal(reduce(s, { type: 'spotlightMode', mode: 'show' }), s);
  const open = reduce(s, { type: 'spotlight', card });
  assert.equal(open.spotlight.mode, 'show');
  assert.equal(reduce(open, { type: 'spotlightMode', mode: 'back' }).spotlight.card?.name, 'Annie');
  assert.equal(reduce(open, { type: 'spotlightMode', mode: 'off' } as unknown as Action), open);
});

test('state from the two-player version still loads', () => {
  const s = restore({ game: 'fab', names: ['A', 'B'], gameWins: [1, 0], roundWins: [2, 1], winsNeeded: 2, spotlight: { card: null, visible: false },
    boards: { fab: { scores: [31, 12], start: 40, characters: [card, null], battlefields: [null, card] } } });
  assert.deepEqual([s.names.length, s.boards.fab.scores[1], s.boards.fab.characters[0]?.name, s.boards.fab.format, s.spotlight.mode, s.boards.fab.battlefields[1].map((c) => c?.name)], [4, 12, 'Annie', 'cc', 'back', ['Annie', undefined, undefined]]);
});

test('a replaced image is used right away by the card on screen', () => {
  const s = run({ type: 'setCard', slot: 'characters', seat: 0, card }, { type: 'spotlight', card });
  const next = reduce(s, { type: 'refreshCard', game: 'riftbound', card: { ...card, image: '/img/uploads/new.png' } });
  assert.equal(next.boards.riftbound.characters[0]?.image, '/img/uploads/new.png');
  assert.equal(next.spotlight.card?.image, '/img/uploads/new.png');
  assert.equal(reduce(s, { type: 'refreshCard', game: 'fab', card }), s);
});

test('three battlefields per player, a fourth slot is refused', () => {
  const set = (index: number): Action => ({ type: 'setCard', slot: 'battlefields', seat: 1, index, card });
  const s = run(set(0), set(1), set(2));
  assert.deepEqual(s.boards.riftbound.battlefields.map((f) => f.filter(Boolean).length), [0, 3, 0, 0]);
  assert.equal(reduce(s, set(3)), s);
});

test('colour filter: combinations and stand-alone choices', () => {
  assert.deepEqual(toggleColor('mtg', ['r'], 'g'), ['r', 'g']);
  assert.deepEqual(toggleColor('mtg', ['r', 'g'], 'c'), ['c']);
  assert.deepEqual(toggleColor('mtg', ['c'], 'w'), ['w']);
  assert.deepEqual(toggleColor('fab', ['red'], 'blue'), ['blue']);
  assert.deepEqual(toggleColor('fab', ['blue'], 'blue'), []);
});

test('logos: added, not duplicated, removed, and the old single logo is kept', () => {
  const s = run({ type: 'addLogo', url: '/img/uploads/a.png' }, { type: 'addLogo', url: '/img/uploads/b.png' }, { type: 'addLogo', url: '/img/uploads/a.png' }, { type: 'addLogo', url: 'https://luar.test/x.png' });
  assert.deepEqual(s.logos, ['/img/uploads/a.png', '/img/uploads/b.png']);
  assert.deepEqual(reduce(s, { type: 'removeLogo', url: '/img/uploads/a.png' }).logos, ['/img/uploads/b.png']);
  assert.deepEqual(restore({ game: 'fab', logo: '/img/uploads/old.png' }).logos, ['/img/uploads/old.png']);
  assert.deepEqual(restore({ game: 'fab', logo: null }).logos, []);
});

test('a score typed for another game is refused', () => {
  const s = run({ type: 'setGame', game: 'mtg' });
  assert.equal(reduce(s, { type: 'setScore', game: 'fab', side: 0, value: 7 }), s);
  assert.equal(reduce(s, { type: 'setScore', game: 'mtg', side: 0, value: 7 }).boards.mtg.scores[0], 7);
});

test('game wins never exceed the games needed', () => {
  const s = run({ type: 'winGame', side: 0 }, { type: 'winGame', side: 0 }, { type: 'setNumber', field: 'winsNeeded', value: 1 });
  assert.equal(s.gameWins[0], 1);
});

test('a spotlight hidden by an older version comes back face down', () => {
  assert.equal(restore({ game: 'fab', spotlight: { card, mode: 'off' } }).spotlight.mode, 'back');
  assert.equal(run({ type: 'spotlight', card }, { type: 'setGame', game: 'fab' }).spotlight.mode, 'back');
});

test('damaged scores in an old file fall back to starting values', () => {
  assert.deepEqual(restore({ game: 'fab', boards: { fab: { scores: ['12', -4, 5000] } } }).boards.fab.scores, [40, 0, 999, 40]);
});

test('every MTG, Duel Masters, Pokémon, Gundam, Hero Rush, Lorcana and Yu-Gi-Oh! format has a slot for a main card', () => {
  for (const game of ['mtg', 'duel-masters', 'pokemon', 'gundam', 'hero-rush', 'lorcana', 'yugioh'] as const) for (const f of FORMATS[game]) {
    const s = run({ type: 'setGame', game }, { type: 'setFormat', format: f.id }, { type: 'setCard', slot: 'characters', seat: 0, card });
    assert.ok(table(s).character, f.id);
    assert.equal(s.boards[game].characters[0]?.name, card.name);
  }
});

test('Indonesian default labels from older versions become English, custom ones stay', () => {
  const s = restore({ game: 'fab', names: ['Pemain 1', 'Budi', 'Pemain 3', 'Pemain Baru'], roundLabel: 'Ronde 2' });
  assert.deepEqual([s.names, s.roundLabel], [['Player 1', 'Budi', 'Player 3', 'Pemain Baru'], 'Round 2']);
});

test('One Piece: the Leader decides the starting life, also after a reset', () => {
  const leader = (life: number) => ({ id: `L${life}`, name: 'Leader', image: null, life });
  const lives = (s: MatchState) => s.boards['one-piece'].scores.slice(0, s.boards['one-piece'].players);
  const s = run({ type: 'setGame', game: 'one-piece' }, { type: 'setCard', slot: 'characters', seat: 0, card: leader(4) }, { type: 'setCard', slot: 'characters', seat: 1, card: leader(6) });
  assert.deepEqual(lives(s), [4, 6]);
  const hit = reduce(s, { type: 'score', game: 'one-piece', side: 0, delta: -1 });
  // Correcting the Leader mid-game keeps the damage already taken.
  assert.deepEqual(lives(reduce(hit, { type: 'setCard', slot: 'characters', seat: 0, card: leader(5) })), [3, 6]);
  for (const a of [{ type: 'resetScores' }, { type: 'winGame', side: 1 }, { type: 'winRound', side: 1 }] as Action[]) assert.deepEqual(lives(reduce(hit, a)), [4, 6]);
  assert.deepEqual(lives(reduce(hit, { type: 'setFormat', format: '2-on-2' })), [2, 4, 3, 3]);
  assert.deepEqual(lives(reduce(hit, { type: 'newMatch' })), [5, 5]);
  assert.deepEqual(lives(restore(JSON.parse(JSON.stringify(s)))), [4, 6]);
});

test('Gundam teams share 8 shields, Pokémon limited formats use 4 prizes', () => {
  const g = run({ type: 'setGame', game: 'gundam' }, { type: 'setFormat', format: 'team-battle' });
  assert.deepEqual([table(g).sides, g.boards.gundam.scores[0]], [2, 8]);
  assert.equal(run({ type: 'setGame', game: 'pokemon' }, { type: 'setFormat', format: 'prerelease' }).boards.pokemon.scores[1], 4);
});

test('saves from before a game was added still open', () => {
  assert.equal(restore({ game: 'fab', boards: {} }).boards.gundam.scores[0], 6);
  const { 'hero-rush': _, ...boards } = initialState().boards;
  assert.deepEqual([restore({ game: 'riftbound', boards }).boards['hero-rush'].scores[0], restore({ game: 'riftbound', boards }).boards['hero-rush'].target], [0, 9]);
});

test('Hero Rush counts Rush Points up from 0 to 9', () => {
  const board = (s: MatchState) => s.boards['hero-rush'];
  const s = run({ type: 'setGame', game: 'hero-rush' }, { type: 'setFormat', format: 'top-cut' }, { type: 'score', game: 'hero-rush', side: 0, delta: 9 });
  assert.deepEqual([board(s).scores[0], board(s).target, board(s).winsNeeded], [9, 9, 2]);
  // The score always starts at 0; only the target can change.
  assert.equal(reduce(s, { type: 'setNumber', field: 'start', value: 5 }), s);
  assert.equal(board(reduce(s, { type: 'setNumber', field: 'target', value: 7 })).target, 7);
  const won = reduce(s, { type: 'winGame', side: 0 });
  assert.deepEqual([board(won).scores[0], won.gameWins[0]], [0, 1]);
});

test('the waiting screen has its own headline, survives a new match and older saved files', () => {
  let s = initialState();
  assert.deepEqual(s.waiting, { on: false, title: 'Starting soon' });
  s = reduce(s, { type: 'waiting', on: true });
  s = reduce(s, { type: 'waiting', title: 'Be right back' });
  assert.deepEqual(reduce(s, { type: 'newMatch' }).waiting, { on: true, title: 'Be right back' });
  assert.equal(reduce(s, { type: 'waiting', on: 'yes' } as any), s);
  assert.equal(reduce(s, { type: 'waiting', title: 5 } as any), s);
  assert.deepEqual(restore(JSON.parse(JSON.stringify(s))).waiting, s.waiting);
  const { waiting, ...old } = s;
  assert.deepEqual(restore(old).waiting, { on: false, title: 'Starting soon' });
});
