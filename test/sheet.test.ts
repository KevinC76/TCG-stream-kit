import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_CELLS, MAX_COLUMNS, MAX_ENTRIES, MAX_FILE, MAX_ROWS, MAX_SHEETS, MAX_TEXT, MAX_UNPACKED, SheetError, readPasted, readSheets } from '../shared/sheet.ts';
import { zip } from '../scripts/make-samples.ts';

const utf8 = (s: string) => new TextEncoder().encode(s);
const csv = async (content: string | Uint8Array) => (await readSheets('a.csv', typeof content === 'string' ? utf8(content) : content))[0].rows;
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (list: [id: string, type: string, target: string][]) => `<Relationships>${list.map(([i, t, target]) => `<Relationship Id="${i}" Type="${REL}/${t}" Target="${target}"/>`).join('')}</Relationships>`;
const row = (cells: string) => `<worksheet><sheetData><row r="1">${cells}</row></sheetData></worksheet>`;
/** A workbook from the XML of its sheets. */
const book = (sheets: string[], extra: Record<string, string | Uint8Array> = {}, deflate = true) => zip({
  '_rels/.rels': rels([['a', 'officeDocument', 'xl/workbook.xml']]),
  'xl/workbook.xml': `<workbook><sheets>${sheets.map((_, i) => `<sheet name="S${i + 1}" sheetId="${i + 1}" r:id="r${i}"/>`).join('')}</sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': rels([...sheets.map((_, i): [string, string, string] => [`r${i}`, 'worksheet', i % 2 ? `/xl/worksheets/s${i}.xml` : `worksheets/s${i}.xml`]), ['s', 'sharedStrings', 'sharedStrings.xml']]),
  'xl/sharedStrings.xml': '<sst/>',
  ...Object.fromEntries(sheets.map((s, i) => [`xl/worksheets/s${i}.xml`, s])), ...extra,
}, deflate);
const xlsx = async (bytes: Uint8Array) => readSheets('a.xlsx', bytes);
/** Refused with a message for the operator that names the file, and quickly. */
async function refused(bytes: Uint8Array, message: RegExp, name = 'a.xlsx', ms = 1500) {
  const start = performance.now();
  await assert.rejects(readSheets(name, bytes), (err: Error) => { assert.ok(err instanceof SheetError); assert.ok(err.message.startsWith(`${name}: `), err.message); assert.match(err.message, message); return true; });
  const took = performance.now() - start;
  assert.ok(took < ms, `took ${Math.round(took)} ms`);
}

test('CSV: every separator, quotes, line breaks in quotes and line endings', async () => {
  const want = [['Player', 'Deck'], ['Sample 1', 'Bravo, Showstopper'], ['Sample 2', 'The "Boss"\nSett'], [], ['Sample 3', 'Kano']];
  for (const sep of [',', ';', '\t']) for (const eol of ['\n', '\r\n', '\r'])
    assert.deepEqual(await csv(['Player|Deck', 'Sample 1|"Bravo, Showstopper"', 'Sample 2|"The ""Boss""\nSett"', '|', 'Sample 3|Kano', '|', ''].join(eol).replaceAll('|', sep)), want, JSON.stringify([sep, eol]));
  assert.deepEqual(await csv('Player;Deck\nSample 1;Bravo, Showstopper\nSample 2;Kano, Dracai of Aether'), [['Player', 'Deck'], ['Sample 1', 'Bravo, Showstopper'], ['Sample 2', 'Kano, Dracai of Aether']]);
  assert.deepEqual(await csv('sep=;\r\na;b'), [[], ['a', 'b']]);
  assert.deepEqual(await csv('a,"b" c,Eustass"Captain"Kid'), [['a', 'b c', 'Eustass"Captain"Kid']]);
});

test('CSV: the encodings that spreadsheets write', async () => {
  const text = 'Pemain;Dek\r\nSample É;Überdragon – “Jabaha”';
  const want = [['Pemain', 'Dek'], ['Sample É', 'Überdragon – “Jabaha”']];
  const le = Buffer.from(text, 'utf16le');
  const be = Buffer.from(le).swap16();
  const windows = Buffer.from(text.replaceAll('–', '\x96').replaceAll('“', '\x93').replaceAll('”', '\x94'), 'latin1');
  for (const [name, bytes] of Object.entries({ utf8: utf8(text), bom: utf8(`\uFEFF${text}`), le: Buffer.concat([Buffer.from([0xff, 0xfe]), le]), be: Buffer.concat([Buffer.from([0xfe, 0xff]), be]), noMark: le, windows }))
    assert.deepEqual(await csv(bytes), want, name);
});

test('pasted text: tabs, typed CSV, and one column of names with a comma', () => {
  assert.deepEqual(readPasted('Hero\tCount\nBravo, Showstopper\t3').rows, [['Hero', 'Count'], ['Bravo, Showstopper', '3']]);
  assert.deepEqual(readPasted('Budi, Kano\nSari, Bravo').rows, [['Budi', 'Kano'], ['Sari', 'Bravo']]);
  assert.deepEqual(readPasted('Hero\nKayo, Armed and Dangerous\nKayo, Berserker Runt').rows, [['Hero'], ['Kayo, Armed and Dangerous'], ['Kayo, Berserker Runt']]);
  assert.deepEqual(readPasted('Hero\nJinx, Loose Cannon\nJinx').rows, [['Hero'], ['Jinx, Loose Cannon'], ['Jinx']]);
  assert.throws(() => readPasted(' \n\t\n'), SheetError);
  assert.throws(() => readPasted('a\n"b'), /row 2 is never closed/);
});

test('XLSX: every kind of cell, gaps, hidden rows and several sheets', async () => {
  const strings = '<sst><si><t>Hero</t></si><si><r><rPr><b/></rPr><t>Bravo, </t></r><r><t xml:space="preserve">Show&amp;stopper &#233;</t></r><rPh sb="0" eb="1"><t>reading aid</t></rPh></si></sst>';
  const first = `<x:worksheet xmlns:x="m"><!-- <row> --><x:sheetData><x:row r="2" hidden="1"><x:c r="A2" t="s"><x:v>0</x:v></x:c><x:c r="C2" t="s"><x:v>1</x:v></x:c><x:c r="D2" s="4"/></x:row>
    <x:row r="4"><x:c><x:v>12.0</x:v></x:c><x:c><x:v>1.2E1</x:v></x:c><x:c t="b"><x:v>1</x:v></x:c><x:c t="str"><x:f>A1&amp;"x>"</x:f><x:v>made</x:v></x:c><x:c t="inlineStr"><x:is><x:t><![CDATA[a<b]]></x:t></x:is></x:c><x:c t="e"><x:v>#N/A</x:v></x:c><x:c r="AA4"><x:v>7</x:v></x:c></x:row></x:sheetData></x:worksheet>`;
  const sheets = await xlsx(book([first, '<worksheet><sheetData/></worksheet>', row('<c><v>1</v></c>')], { 'xl/sharedStrings.xml': strings }));
  assert.deepEqual(sheets.map((s) => s.name), ['S1', 'S3']);
  assert.deepEqual(sheets[0].rows, [[], ['Hero', '', 'Bravo, Show&stopper é'], [], ['12', '12', 'TRUE', 'made', 'a<b', '#N/A', ...Array(20).fill(''), '7']]);
});

test('other files: the message says what to do', async () => {
  const old = (s = '') => Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(600), Buffer.from(s, 'utf16le')]);
  await refused(old(), /old Excel file \(\.xls\).*Save As/, 'a.xls');
  await refused(old('EncryptedPackage'), /has a password/);
  await refused(zip({ mimetype: 'application/vnd.oasis.opendocument.spreadsheet', 'content.xml': '<x/>' }), /OpenDocument/, 'a.ods');
  await refused(zip({ 'Index/Document.iwa': 'x' }), /Numbers file.*Export To/, 'a.numbers');
  await refused(zip({ 'photo.jpg': 'x' }), /zip file, not a spreadsheet/, 'a.zip');
  await refused(zip({ '_rels/.rels': rels([['a', 'officeDocument', 'word/document.xml']]), 'word/_rels/document.xml.rels': rels([]), 'word/document.xml': '<document/>' }), /not a spreadsheet/, 'a.docx');
  await refused(utf8('<html><table>'), /web page/, 'a.xls');
  await refused(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 13, 0, 0, 1, 7]), /not a table/, 'a.png');
  await refused(utf8('hello'), /not a real \.xlsx/);
  await refused(new Uint8Array(), /empty/);
  await refused(utf8('\n\n'), /nothing in the file/, 'a.csv');
});

test('damaged XLSX files', async () => {
  const good = book([row('<c t="inlineStr"><is><t>Bravo</t></is></c>')]);
  assert.equal((await xlsx(good))[0].rows[0][0], 'Bravo');
  for (const part of [0.2, 0.5, 0.9]) await refused(good.subarray(0, good.length * part), /damaged/);
  const plain = book([row('<c t="inlineStr"><is><t>Bravo</t></is></c>')], {}, false);
  plain[plain.indexOf('Bravo')] ^= 1;
  await refused(plain, /damaged \(a part has changed/);
  const locked = book([row('')]);
  for (let i = locked.indexOf('PK\x01\x02'); i >= 0; i = locked.indexOf('PK\x01\x02', i + 1)) locked[i + 8] |= 1;
  await refused(locked, /has a password/);
  await refused(book([row('<c t="s"><v>5</v></c>')]), /damaged/);
  await refused(book(['<worksheet><row><c r="A1']), /damaged/);
  // Any single changed byte gives a table or a SheetError, and never hangs.
  for (let i = 0; i < good.length; i += 3) {
    const bad = Buffer.from(good); bad[i] ^= 0xff;
    await xlsx(bad).catch((err) => assert.ok(err instanceof SheetError));
  }
});

test('entities of its own and links to outside are never followed', async (t) => {
  const fetched = t.mock.method(globalThis, 'fetch', async () => { throw new Error('no network'); });
  const bomb = `<!DOCTYPE a [<!ENTITY a "ha"><!ENTITY b "${'&a;'.repeat(50)}"><!ENTITY f SYSTEM "file:///etc/passwd">]>`;
  await refused(book([bomb + row('<c t="str"><v>&b;&f;</v></c>')]), /DOCTYPE/);
  assert.equal((await xlsx(book([row('<c t="str"><v>&b;&constructor;</v></c>')])))[0].rows[0][0], '&b;&constructor;');
  await refused(book([row('')], { 'xl/_rels/workbook.xml.rels': rels([['r0', 'worksheet', 'http://example.com/sheet.xml']]) }), /damaged/);
  assert.equal(fetched.mock.callCount(), 0);
});

test('keys like __proto__ are plain text', async () => {
  const text = '__proto__,constructor\ntoString,hasOwnProperty';
  assert.deepEqual(await csv(text), [['__proto__', 'constructor'], ['toString', 'hasOwnProperty']]);
  const sheets = await xlsx(book([row('<c r="__proto__1" t="str"><v>__proto__</v></c><c t="constructor"><v>x</v></c>')], { __proto__x: 'a', constructor: 'b' }));
  assert.deepEqual(sheets[0].rows, [['__proto__', 'x']]);
  await refused(book([row('<c t="s"><v>__proto__</v></c>')]), /damaged/);
  assert.equal(({} as any).x, undefined);
});

test('limits: size, unpacked size, parts and sheets', async () => {
  await refused(new Uint8Array(MAX_FILE + 1), /larger than 5 MB/, 'a.csv');
  assert.throws(() => readPasted('a'.repeat(MAX_FILE + 1)), /larger than 5 MB/);
  const bomb = book([row(' '.repeat(200 * 1024 * 1024))]);
  assert.ok(bomb.length < MAX_FILE);
  await refused(bomb, /when unpacked/);
  // The same bomb, with a header that says it is tiny.
  for (let i = bomb.indexOf('PK\x01\x02'); i >= 0; i = bomb.indexOf('PK\x01\x02', i + 1)) bomb.writeUInt32LE(10, i + 24);
  await refused(bomb, /when unpacked/);
  // Many sheets that point to one part count every time.
  const big = row(' '.repeat(MAX_UNPACKED / 4));
  await refused(book(Array(6).fill(''), { 'xl/_rels/workbook.xml.rels': rels(Array.from({ length: 6 }, (_, i) => [`r${i}`, 'worksheet', 'worksheets/s0.xml'])), 'xl/worksheets/s0.xml': big }), /when unpacked/);
  await refused(zip(Object.fromEntries(Array.from({ length: MAX_ENTRIES + 1 }, (_, i) => [`p${i}`, '']))), /more than 2000 parts/);
  await refused(book(Array(MAX_SHEETS + 1).fill(row(''))), /more than 100 sheets/);
});

test('limits: rows, columns, cells and text', async () => {
  const line = (n: number) => Array(n).fill('a').join('\n');
  assert.equal((await csv(line(MAX_ROWS))).length, MAX_ROWS);
  await refused(utf8(line(MAX_ROWS + 1)), /more than 10000 rows/, 'a.csv');
  await refused(utf8(Array(MAX_COLUMNS + 1).fill('a').join(',')), /more than 200 columns/, 'a.csv');
  await refused(utf8(','.repeat(1_000_000)), /more than 200000 cells/, 'a.csv');
  await refused(utf8('\n'.repeat(1_000_000)), /more than 200000 cells/, 'a.csv');
  await refused(book([row('<c s="1"/>'.repeat(1_000_000))]), /more than 200000 cells/);
  await refused(book([`<worksheet>${'<row/>'.repeat(1_000_000)}</worksheet>`]), /more than 200000 cells/);
  await refused(book([row('')], { 'xl/sharedStrings.xml': `<sst>${'<si/>'.repeat(1_000_000)}</sst>` }), /more than 200000 cells/);
  await refused(book(['<worksheet><row r="1048576"><c><v>1</v></c></row></worksheet>']), /more than 10000 rows/);
  await refused(book([row('<c r="XFD1"><v>1</v></c>')]), /more than 200 columns/);
  // Formatting far away without a value is common and harmless.
  assert.deepEqual((await xlsx(book(['<worksheet><row r="1"><c><v>1</v></c><c r="XFD1" s="1"/></row><row r="1048576"><c s="1"/></row></worksheet>'])))[0].rows, [['1']]);
  assert.equal((await csv(`${'x'.repeat(5000)},b`))[0][0].length, MAX_TEXT);
  assert.equal((await xlsx(book([row('<c t="s"><v>0</v></c>'.repeat(3))], { 'xl/sharedStrings.xml': `<sst><si><t>${'x'.repeat(5000)}</t></si></sst>` })))[0].rows[0][2].length, MAX_TEXT);
  assert.ok(MAX_CELLS > MAX_ROWS * 10);
});

/** Time of the processor, so other programs on a busy computer do not count. */
const cpu = (start: NodeJS.CpuUsage) => process.cpuUsage(start).user / 1000;
test('text made to slow the reader down is still quick', async () => {
  const n = 1_500_000;
  for (const s of [' '.repeat(n), '"'.repeat(n), `a${' "'.repeat(n / 2)}`, 'a '.repeat(n / 2), '<'.repeat(n)]) {
    const start = process.cpuUsage();
    await csv(s).catch((err) => assert.ok(err instanceof SheetError));
    assert.ok(cpu(start) < 1500, JSON.stringify(s.slice(0, 5)));
  }
  for (const s of ['<'.repeat(n), '<a '.repeat(n), `<c ${' r '.repeat(n)}>`, `<c ${' r="'.repeat(n)}`, '&'.repeat(n), '&#'.repeat(n), '_x00'.repeat(n), '<a/>'.repeat(n), `<c${' '.repeat(n)}/>`, '<!--'.repeat(n)]) {
    const start = process.cpuUsage();
    await xlsx(book([row(s)])).catch((err) => assert.ok(err instanceof SheetError, String(err)));
    assert.ok(cpu(start) < 2500, `${JSON.stringify(s.slice(0, 9))} took ${Math.round(cpu(start))} ms`);
  }
});

test('one cell far to the right in every row, on many sheets, does not fill the memory', async () => {
  const far = Array.from({ length: 10_000 }, (_, i) => `<row r="${i + 1}"><c r="GR${i + 1}"><v>1</v></c></row>`).join('');
  await assert.rejects(xlsx(book(Array(40).fill(far))), /more than 200000 cells/);
});
