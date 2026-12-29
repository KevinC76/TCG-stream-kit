import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { countDecks, guessColumns, toEntrants, unwrap, type Columns } from '../shared/decklist.ts';
import { GAME_IDS, type GameId } from '../shared/game.ts';
import { cleanMetagame } from '../shared/metagame.ts';
import { readPasted, readSheets } from '../shared/sheet.ts';
import { DECKS, samples } from '../scripts/make-samples.ts';

const table = (text: string) => readPasted(text.replaceAll('|', '\t')).rows;
const cols = (c: Partial<Columns>): Columns => ({ header: false, deck: null, deck2: null, count: null, player: null, place: null, ...c });
const guess = (text: string, game: GameId = 'fab') => guessColumns(game, table(text));
/** Reads with the guessed columns. */
const read = (text: string, game: GameId = 'fab') => { const rows = table(text); return countDecks(game, rows, guessColumns(game, rows)); };
const short = (r: ReturnType<typeof countDecks>) => r.decks.map((d) => `${d.name}=${d.count}`).join(' ');

test('columns from headings, in English and Indonesian', () => {
  for (const [head, want] of [
    ['Rank|Player|Hero', { place: 0, player: 1, deck: 2 }],
    ['Peringkat|Nama Pemain|Dek', { place: 0, player: 1, deck: 2 }],
    ['Standing|Name|Points|Deck Name', { place: 0, player: 1, deck: 3 }],
    ['Seed|PlayerName|DeckName', { place: 0, player: 1, deck: 2 }],
    ['Juara|Pemain|Total|Hero', { place: 0, player: 1, deck: 3 }],
  ] as const) assert.deepEqual(guess(`${head}\n1|b|c|d\n2|e|f|g`), cols({ header: true, ...want }), head);
  for (const head of ['Player|Deck URL|Archetype', 'Player|Deck|Hero']) assert.deepEqual(guess(`${head}\nBudi|b|c\nSari|e|f`), cols({ header: true, player: 0, deck: 2 }), head);
  for (const [head, want] of [
    ['Hero|Count', { deck: 0, count: 1 }], ['Dek|Jumlah', { deck: 0, count: 1 }], ['Nama|Jumlah', { deck: 0, count: 1 }], ['Archetype|Players', { deck: 0, count: 1 }],
    ['Nama Dek|Jumlah Pemain', { deck: 0, count: 1 }], ['Legend|Number of players|Share', { deck: 0, count: 1 }], ['Deck|Jumlah Dek', { deck: 0, count: 1 }],
  ] as const) assert.deepEqual(guess(`${head}\nBravo|12|50%\nKano|3|10%`), cols({ header: true, ...want }), head);
});

test('columns from the contents when there is no heading', () => {
  assert.deepEqual(guess('Bravo\nKano\nBravo'), cols({ deck: 0 }));
  assert.deepEqual(guess('Bravo|12\nKano|3\nFai|1'), cols({ deck: 0, count: 1 }));
  assert.deepEqual(guess('1|Budi|Bravo\n2|Sari|Kano\n3|Adi|Bravo'), cols({ place: 0, player: 1, deck: 2 }));
  assert.deepEqual(guess('Bravo|Budi\nKano|Sari\nBravo|Adi'), cols({ player: 1, deck: 0 }));
  assert.deepEqual(guess('Budi|Amber|Steel\nSari|Ruby|Amber\nAdi|Steel|Amber', 'lorcana'), cols({ player: 0, deck: 1, deck2: 2 }));
  assert.deepEqual(guess('Amber/Steel|5\nRuby/Amber|9', 'lorcana'), cols({ deck: 0, count: 1 }));
  assert.deepEqual(guessColumns('fab', []), cols({}));
});

test('titles above and totals below are skipped, and it says so', () => {
  const r = read('Friday tournament\nDeck list|round 5\n\nHero|Count\nBravo|3\nKano|2\nHero|Count\nFai|1\nTotal|6');
  assert.equal(short(r), 'Bravo=3 Kano=2 Fai=1');
  assert.deepEqual(r.skipped.map((s) => `${s.line} ${s.why}`), ['1 Title above the table.', '2 Title above the table.', '7 The heading again.', '9 Total line.']);
  for (const total of ['Total', 'TOTAL:', 'Jumlah', 'Grand Total', 'Total pemain', 'Total: 6 players', 'Subtotal']) assert.equal(short(read(`Hero|Count\nBravo|3\n${total}|3`)), 'Bravo=3', total);
  assert.equal(short(read('Deck|Count\nTotal War|3', 'mtg')), 'Total War=3');
  // Without a heading.
  assert.deepEqual(read('Friday\nBravo|3\nKano|2').skipped, [{ line: 1, why: 'Title above the table.' }]);
});

test('counts: what is a number and what is not, with the reason', () => {
  const r = countDecks('mtg', [['A', '12'], ['B', '12.0'], ['C', ' 12 '], ['D', '12,0'], ['E', '1.200'], ['F', '23%'], ['G', '-3'], ['H', '2.5'], ['I', 'many'], ['J', ''], ['K', '0'], ['L', '999999999'], ['', '4'], ['-', '4'], ['#N/A', '1']], cols({ deck: 0, count: 1 }));
  assert.equal(short(r), 'E=1200 A=12 B=12 C=12 D=12');
  assert.deepEqual(r.skipped.map((s) => s.line), [6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  for (const [i, why] of [/percentage/, /negative/, /not a whole number/, /not a number/, /No count/, /is 0/, /too large/, /No deck name/, /No deck name/, /formula error/].entries()) assert.match(r.skipped[i].why, why);
});

test('capitals and spaces do not make another deck; keys like __proto__ are names', () => {
  assert.deepEqual(read('Hero\nbravo\nBravo\nBravo\nBRA VO\nKano').decks, [{ name: 'Bravo', count: 4, colors: [] }, { name: 'Kano', count: 1, colors: [] }]);
  assert.equal(short(read('Deck\n__proto__\nconstructor\n__proto__', 'mtg')), '__proto__=2 constructor=1');
});

test('Lorcana: every way to write a pair of inks', () => {
  const want = [{ name: 'Amber/Steel', count: 6, colors: ['amber', 'steel'] }, { name: 'Ruby', count: 1, colors: ['ruby'] }];
  assert.deepEqual(read('Inks\nAmber/Steel\nSteel-Amber\nAmber & Steel\nsteel amber\nAmber dan Steel\nAmberSteel\nRuby', 'lorcana').decks, want);
  const two = 'Player|Ink 1|Ink 2\na|Amber|Steel\nb|Steel|Amber\nc|Ruby|';
  assert.deepEqual(read(two, 'lorcana').decks.map((d) => [d.name, d.count]), [['Amber/Steel', 2], ['Ruby', 1]]);
  assert.deepEqual(guess('Player|Color 1|Color 2\na|Amber|Steel', 'lorcana'), cols({ header: true, player: 0, deck: 1, deck2: 2 }));
  // A deck with a name of its own keeps it.
  assert.deepEqual(read('Deck\nAmber Steel Songs\nHyperaggro', 'lorcana').decks.map((d) => [d.name, d.colors]), [['Amber Steel Songs', ['amber', 'steel']], ['Hyperaggro', []]]);
});

test('alike: typing differences are reported and never merged', () => {
  const pairs = (names: string, game: GameId = 'mtg') => read(`Deck\n${names.replaceAll(', ', '\n')}`, game).alike.map((p) => p.sort().join(' ~ '));
  assert.deepEqual(pairs('Izzet Phoenix, Izet Phoenix, Azorius Control'), ['Izet Phoenix ~ Izzet Phoenix']);
  assert.deepEqual(pairs("Kai'Sa, KaiSa, Kaisa"), ["Kai'Sa ~ KaiSa"]);
  assert.deepEqual(read('Hero\nJinx, Loose Cannon\nJinx\nVi, Destructive', 'riftbound').alike.length, 1);
  // Real decks that are not the same.
  assert.deepEqual(pairs('Kano, Kayo, UR Control, UB Control, Deck 1, Deck 2, OP05-060 Luffy, OP05-061 Luffy, Mono Red, Mono Green'), []);
  assert.deepEqual(read('Inks\nAmber/Steel\nAmber/Emerald', 'lorcana').alike, []);
  const many = Array.from({ length: 5000 }, (_, i) => [`${'abcdefghij'[i % 10].repeat(200)}${i}`]);
  const start = performance.now();
  countDecks('mtg', many, cols({ deck: 0 }));
  assert.ok(performance.now() - start < 1500);
});

test('a top cut: sorted by place, with the rows that have no name', () => {
  const rows = table('Top cut\nPlace|Player|Hero\n2|Sari|Kano\nJuara 1|Budi|Bravo\nT3|Adi|\n4||Fai\n-|Eka|Fai\nTotal|5');
  const r = toEntrants(rows, guessColumns('fab', rows));
  assert.deepEqual(r.entrants, [{ name: 'Budi', deck: 'Bravo' }, { name: 'Sari', deck: 'Kano' }, { name: 'Adi', deck: '' }, { name: 'Eka', deck: 'Fai' }]);
  assert.deepEqual(r.skipped.map((s) => s.line), [1, 6, 8]);
  assert.deepEqual(toEntrants([['Budi'], ['Sari']], cols({ player: 0 })).entrants.map((e) => e.name), ['Budi', 'Sari']);
});

test('sample files: both formats and both shapes give the counts they were made from', async () => {
  const dir = join(import.meta.dirname, '..', 'web', 'public', 'samples');
  for (const [name, content] of samples()) assert.ok(readFileSync(join(dir, name)).equals(Buffer.from(content as string)), `${name} is out of date: node scripts/make-samples.ts`);
  for (const game of GAME_IDS) {
    const want = [...DECKS[game]].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en'));
    const players = want.reduce((n, [, c]) => n + c, 0);
    assert.ok(players >= 32 && players <= 64, `${game}: ${players} players`);
    const seen = [];
    for (const kind of ['players', 'decks']) for (const type of ['csv', 'xlsx']) {
      const file = `${game}-${kind}.${type}`;
      const sheets = await readSheets(file, readFileSync(join(dir, file)));
      assert.equal(sheets.length, 1);
      const { rows } = sheets[0];
      assert.match(rows[0][0], /^SAMPLE DATA/);
      const columns = guessColumns(game, rows);
      const r = countDecks(game, rows, columns);
      assert.deepEqual(r.decks.map((d) => [d.name, d.count]), want, file);
      assert.deepEqual(r.alike, [], file);
      assert.deepEqual(r.skipped.map((s) => s.why), kind === 'decks' ? ['Title above the table.', 'Total line.'] : ['Title above the table.'], file);
      assert.ok(r.decks.every((d) => d.colors.length === (game === 'lorcana' ? 2 : 0)));
      assert.equal(cleanMetagame(game, r.decks, () => null)?.total, players);
      if (kind === 'players') {
        const { entrants } = toEntrants(rows, columns);
        assert.deepEqual([entrants.length, entrants[0].name, entrants[7].name], [players, 'Sample Player 01', 'Sample Player 08']);
        assert.ok(entrants.every((e) => /^Sample Player \d\d$/.test(e.name) && e.deck));
      }
      seen.push([kind, rows]);
    }
    assert.deepEqual([seen[0], seen[2]], [seen[1], seen[3]], `${game}: CSV and XLSX hold the same table`);
  }
});

test('points are never taken for a number of decks', () => {
  const people = '1|Budi|Bravo|12\n2|Sari|Kano|9\n3|Adi|Bravo|9';
  for (const name of ['Full Name', 'Nama Lengkap', 'Pilot', 'Nama Siswa', 'Gamer Tag'])
    assert.equal(short(read(`Rank|${name}|Hero|Total\n${people}`)), 'Bravo=2 Kano=1', name);
  assert.equal(short(read('Rank|Hero|Total\n1|Bravo|12\n2|Kano|9\n3|Bravo|9')), 'Bravo=2 Kano=1');
  // A list of decks may have a rank and a second column too.
  assert.equal(short(read('Rank|Hero|Class|Total\n1|Bravo|Guardian|12\n2|Kano|Wizard|9\n3|Fai|Ninja|2\n4|Oldhim|Guardian|1')), 'Bravo=12 Kano=9 Fai=2 Oldhim=1');
  assert.equal(short(read('Hero|Pilots\nBravo|3\nKano|2')), 'Bravo=3 Kano=2');
  // Without a deck column the operator chooses, so no name of a player is looked up.
  for (const head of ['Player|Total', 'Pemain|Jumlah', 'Nama Peserta|Total']) assert.equal(guess(`${head}\nBudi|12\nSari|9`).deck, null, head);
});

test('rows that Excel put in one cell are split again, but names with a comma are not', () => {
  const cells = (text: string) => readPasted(text).rows;
  const saved = cells('Player,Hero\n"Ayu,""Bravo, Showstopper"""\n"Budi,""Kano, Dracai of Aether"""\n"Citra,""Bravo, Showstopper"""');
  const counted = (rows: string[][]) => short(countDecks('fab', rows, guessColumns('fab', rows)));
  assert.equal(counted(unwrap(saved)), 'Bravo, Showstopper=2 Kano, Dracai of Aether=1');
  assert.equal(counted(unwrap(cells('"Hero,Count"\n"""Bravo, Showstopper"",5"\n"""Kano, Dracai of Aether"",3"'))), 'Bravo, Showstopper=5 Kano, Dracai of Aether=3');
  for (const text of ['Hero\n"Bravo, Showstopper"\n"Kano, Dracai of Aether"', '"Bravo, Showstopper"\n"Kano, Dracai of Aether"', 'Player,Hero\nAyu,"Bravo, Showstopper"\nBudi,Kano']) assert.deepEqual(unwrap(cells(text)), cells(text));
});

test('a small file whose cells hold hundreds of others is refused before it fills the memory', () => {
  const wide = 'a,'.repeat(150);
  const bomb = (heading: string) => [[heading], ...Array.from({ length: 1999 }, () => [wide])];
  assert.throws(() => unwrap(bomb('Hero,Count')), /more than 200000 cells/);
  assert.equal(unwrap(bomb('some,text')).length, 2000);
  const budget = { cells: 7 };
  assert.equal(unwrap([['Hero,Count'], ['Kano,3']], budget)[1].length, 2);
  assert.throws(() => unwrap([['Hero,Count'], ['Kano,3']], budget), /cells/, 'the sheets of a file share one limit');
});
