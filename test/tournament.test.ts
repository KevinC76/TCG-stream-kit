import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bracketAffected, bracketRounds, seedOrder, type Bracket } from '../shared/bracket.ts';
import { initialState, reduce, restore, type MatchState } from '../shared/game.ts';
import { chartRows, share } from '../shared/metagame.ts';

const entrants = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Player ${i + 1}`, deck: '' }));
const start = (n: number) => reduce(initialState(), { type: 'bracketStart', entrants: entrants(n) });
/** The better seed always wins. */
function playAll(s: MatchState) {
  for (let round = 0; round < s.bracket!.winners.length; round++) for (let match = 0; match < s.bracket!.winners[round].length; match++) {
    const m = bracketRounds(s.bracket!)[round][match];
    if (!m.bye) s = reduce(s, { type: 'bracketWin', round, match, side: m.seeds[0]! < m.seeds[1]! ? 0 : 1 });
  }
  return s;
}

test('seeds: 1 and 2 are in different halves, and every pair adds up', () => {
  assert.deepEqual(seedOrder(4), [1, 4, 2, 3]);
  for (const size of [2, 4, 8, 16, 32]) {
    const o = seedOrder(size);
    assert.equal(new Set(o).size, size);
    assert.ok(o.indexOf(1) < size / 2 && o.indexOf(2) >= size / 2);
    for (let i = 0; i < size; i += 2) assert.equal(o[i] + o[i + 1], size + 1);
  }
});

test('every cut from 2 to 32 can be played to the end, with byes for the best seeds', () => {
  for (let n = 2; n <= 32; n++) {
    const first = bracketRounds(start(n).bracket!)[0];
    const byes = first.filter((m) => m.bye).map((m) => m.winner!).sort((a, b) => a - b);
    assert.deepEqual(byes, Array.from({ length: first.length * 2 - n }, (_, i) => i + 1), `${n} players`);
    const rounds = bracketRounds(playAll(start(n)).bracket!);
    assert.equal(rounds.at(-1)![0].winner, 1);
    const semi = rounds.at(-2);
    if (semi && n >= 4) assert.deepEqual(semi.flatMap((m) => m.seeds).sort(), [1, 2, 3, 4]);
  }
});

test('another winner opens the later matches on that path only', () => {
  let s = playAll(start(8));
  const match = bracketRounds(s.bracket!)[0].findIndex((m) => m.seeds.includes(1));
  assert.equal(bracketAffected(s.bracket!, 0, match), 2);
  s = reduce(s, { type: 'bracketWin', round: 0, match, side: 1 });
  const rounds = bracketRounds(s.bracket!);
  assert.equal(rounds[2][0].winner, null);
  assert.ok(rounds[1].flatMap((m) => m.seeds).includes(8));
  assert.equal(rounds[1].filter((m) => m.winner !== null).length, 1);
});

test('results that cannot be: unknown opponent, a bye, a match that does not exist', () => {
  const s = start(6);
  const bye = bracketRounds(s.bracket!)[0].findIndex((m) => m.bye);
  for (const [round, match] of [[1, 0], [0, bye], [9, 0], [0, 99]]) assert.equal(reduce(s, { type: 'bracketWin', round, match, side: 0 }), s);
  for (const n of [0, 1, 33]) assert.equal(reduce(initialState(), { type: 'bracketStart', entrants: entrants(n) }).bracket, null);
});

test('Play on the table fills in names and round, and leaves 4-player formats alone', () => {
  let s = reduce({ ...start(8), roundWins: [3, 1, 0, 0] }, { type: 'bracketTable', round: 0, match: 0 });
  assert.deepEqual([s.names[0], s.names[1], s.roundLabel, s.roundWins[0]], ['Player 1', 'Player 8', 'Quarterfinals', 0]);
  s = reduce(reduce(start(8), { type: 'setGame', game: 'mtg' }), { type: 'setFormat', format: 'commander' });
  assert.equal(reduce(s, { type: 'bracketTable', round: 0, match: 0 }), s);
});

test('a bracket and a metagame survive a restart; damaged ones are dropped', () => {
  let s = playAll(start(12));
  s = reduce(s, { type: 'metagame', game: 'fab', rows: [{ name: 'Bravo', count: 3, image: null, colors: [] }, { name: 'Kano', count: 5, image: null, colors: [] }] });
  assert.deepEqual(s.metagame!.rows.map((r) => r.name), ['Kano', 'Bravo']);
  assert.deepEqual(restore(JSON.parse(JSON.stringify(s))), s);
  const broken = restore({ ...s, bracket: { entrants: 'x' } as unknown as Bracket, metagame: { game: 'fab', rows: [{ name: '', count: -1 }] } });
  assert.deepEqual([broken.bracket, broken.metagame], [null, null]);
});

test('chart: ten decks plus Other, and shares', () => {
  const rows = Array.from({ length: 14 }, (_, i) => ({ name: `Deck ${i}`, count: 14 - i, image: null, colors: [] }));
  const { metagame } = reduce(initialState(), { type: 'metagame', game: 'mtg', rows });
  const chart = chartRows(metagame!);
  assert.equal(chart.rows.length, 10);
  assert.equal(chart.rows.reduce((n, r) => n + r.count, 0) + chart.other, metagame!.total);
  assert.deepEqual([share(22, 100), share(1, 64), share(1, 1), share(1, 20)], ['22%', '1.6%', '100%', '5%']);
});

test('a match number that is not a number changes nothing', () => {
  const s = start(4);
  for (const type of ['bracketWin', 'bracketTable']) for (const [round, match] of [['map', 'length'], ['0', '0'], [0.5, 0], [null, 0]]) assert.equal(reduce(s, { type, round, match, side: 0 } as any), s);
});
