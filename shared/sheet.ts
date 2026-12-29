/**
 * Reads a table from .csv and .xlsx, in the browser and in Node, without a library.
 * The file comes from a stranger: every loop has a limit, sizes are counted while unpacking, and nothing outside the file is ever loaded.
 */
export interface Sheet { name: string; /** Row 1 of the spreadsheet is rows[0]. Empty rows are []; empty cells at the end of a row are left out. */ rows: string[][] }
/** The text is for the operator: the file, the cause and the fix. */
export class SheetError extends Error {}

const MB = 1024 * 1024;
export const MAX_FILE = 5 * MB;
/** All parts of an .xlsx that are read, together. */
export const MAX_UNPACKED = 20 * MB;
export const MAX_ENTRIES = 2000;
export const MAX_SHEETS = 100;
export const MAX_ROWS = 10_000;
export const MAX_COLUMNS = 200;
/** Per file, with empty cells: formatting alone also makes cells, and one cell far to the right makes a whole row. */
export const MAX_CELLS = 200_000;
/** Longer text is cut. A name is never this long. */
export const MAX_TEXT = 300;

const COPY = 'Copy only the table into a new file and try again.';
const damaged = (what: string) => new SheetError(`The file is damaged (${what}). Open it in Excel or Google Sheets, save it again as .xlsx or .csv, and try again.`);
const cell = (s: string) => s.slice(0, MAX_TEXT * 2).trim().slice(0, MAX_TEXT);

/** Drops the empty cells and rows at the end, and checks the size of what is left. */
function tidy(rows: string[][], budget = { cells: MAX_CELLS }): string[][] {
  const clean = Array.from(rows, (r) => {
    const row = Array.from(r ?? [], (c) => c ?? '');
    while (row.length && !row.at(-1)) row.pop();
    if (row.length > MAX_COLUMNS) throw new SheetError(`The table has more than ${MAX_COLUMNS} columns. ${COPY}`);
    if ((budget.cells -= row.length) < 0) throw tooManyCells();
    return row;
  });
  while (clean.length && !clean.at(-1)!.length) clean.pop();
  if (clean.length > MAX_ROWS) throw new SheetError(`The table has more than ${MAX_ROWS} rows. ${COPY}`);
  return clean;
}
export const tooManyCells = () => new SheetError(`The table has more than ${MAX_CELLS} cells. Empty cells with a format count too. ${COPY}`);

// ---------- text ----------

/** Windows-1252 differs from Latin-1 here, and some versions of Node decode it as Latin-1. */
const CP1252 = '€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ';

function decode(bytes: Uint8Array): string {
  const [a, b] = bytes;
  // UTF-16 without a mark: every other byte of plain text is zero.
  const start = bytes.subarray(0, 200);
  const zeros = (odd: number) => start.reduce((n, v, i) => n + Number(v === 0 && i % 2 === odd), 0);
  const [even, odd] = [zeros(0), zeros(1)];
  if ((a === 0xff && b === 0xfe) || (odd > start.length / 4 && !even)) return new TextDecoder('utf-16le').decode(bytes);
  if ((a === 0xfe && b === 0xff) || (even > start.length / 4 && !odd)) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { /* Excel on Windows */ }
  return new TextDecoder('windows-1252').decode(bytes).replace(/[\x80-\x9f]/g, (c) => CP1252[c.charCodeAt(0) - 0x80]);
}

/** The separator that is on the most lines. On a tie a comma is part of the names. */
function separator(text: string): string {
  const seps = ['\t', ';', ','];
  const lines: { counts: number[]; filled: boolean }[] = [];
  let line = { counts: [0, 0, 0], filled: false };
  let quoted = false, atStart = true, tight = false;
  for (let i = 0; i <= text.length && lines.length < 200; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') quoted = false; continue; }
    if (c === undefined || c === '\n' || c === '\r') { if (line.filled) lines.push(line); line = { counts: [0, 0, 0], filled: false }; atStart = true; continue; }
    if (c === '"' && atStart) { quoted = true; line.filled = true; continue; }
    const s = seps.indexOf(c);
    if (s >= 0) line.counts[s]++;
    if (c === ',' && text[i + 1] !== ' ') tight = true;
    if (c !== ' ') line.filled = true;
    atStart = s >= 0 || (atStart && c === ' ');
  }
  const on = (s: number) => lines.filter((l) => l.counts[s]).length;
  const best = [0, 1, 2].reduce((a, b) => (on(b) > on(a) ? b : a));
  // One copied column: a heading, and "Bravo, Showstopper" below it. That comma separates nothing.
  if (best === 2 && !tight && !lines[0].counts[2]) return '\t';
  return seps[best];
}

function parseText(text: string): string[][] {
  if (text.includes('\0')) throw new SheetError('This is not a table. Choose an .xlsx or .csv file.');
  if (/^\s{0,50}(<(!doctype|html|table|\?xml|workbook)|\{\\rtf|%PDF)/i.test(text.slice(0, 100))) throw new SheetError('This is a web page or document with the name of a spreadsheet. Open it in Excel, save it as .xlsx, and try again.');
  // Excel writes and reads this first line.
  const told = /^sep=(.)(?=[\r\n]|$)/i.exec(text);
  const sep = told ? told[1] : separator(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cells = 0;
  for (let i = 0; ;) {
    if (++cells > MAX_CELLS) throw tooManyCells();
    let value = '';
    let open = i;
    while (text[open] === ' ') open++;
    if (text[open] === '"') {
      for (i = open + 1; ; i++) {
        const end = text.indexOf('"', i);
        if (end < 0) throw new SheetError(`A quote (") that starts in row ${rows.length + 1} is never closed. Add the closing quote or remove the first one.`);
        value += text.slice(i, end);
        i = end + 1;
        if (text[i] !== '"') break;
        value += '"';
      }
    }
    let end = i;
    while (end < text.length && text[end] !== sep && text[end] !== '\n' && text[end] !== '\r') end++;
    row.push(cell(value + text.slice(i, end)));
    if (text[end] === sep) { i = end + 1; continue; }
    rows.push(row);
    row = [];
    if (end >= text.length) break;
    i = end + (text[end] === '\r' && text[end + 1] === '\n' ? 2 : 1);
  }
  if (told) rows[0] = [];
  return tidy(rows);
}

/** Text copied from a spreadsheet, or typed as CSV. */
export function readPasted(text: string): Sheet {
  if (text.length > MAX_FILE) throw new SheetError(`The text is larger than ${MAX_FILE / MB} MB. Copy only the table.`);
  const rows = parseText(text.replace(/^\uFEFF/, ''));
  if (!rows.length) throw new SheetError('There is nothing in the text. Copy the table again, with its heading.');
  return { name: 'Pasted', rows };
}

// ---------- zip ----------

let crcTable: Uint32Array | undefined;
function crc32(bytes: Uint8Array): number {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  let crc = ~0;
  for (const b of bytes) crc = crcTable[(crc ^ b) & 255] ^ (crc >>> 8);
  return ~crc >>> 0;
}

/** Unpacks one part, up to `max` bytes. The size in the header is not trusted. */
async function inflate(packed: Uint8Array, max: number): Promise<Uint8Array | null> {
  const reader = new Blob([packed as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.length; }
  return all;
}

interface Zip { names: string[]; has: (name: string) => boolean; text: (name: string) => Promise<string> }

function openZip(bytes: Uint8Array): Zip {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  for (const last = Math.max(0, end - 0xffff); end >= last && view.getUint32(end, true) !== 0x06054b50; end--);
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw damaged('its end is missing, so the copy or download may have stopped halfway');
  const count = view.getUint16(end + 10, true);
  if (count > MAX_ENTRIES) throw new SheetError(`The file has more than ${MAX_ENTRIES} parts inside. ${COPY}`);
  const entries = new Map<string, { flags: number; method: number; crc: number; size: number; at: number }>();
  for (let i = 0, at = view.getUint32(end + 16, true); i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw damaged('its list of parts is broken');
    const name = view.getUint16(at + 28, true);
    entries.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + name)).replaceAll('\\', '/').toLowerCase(),
      { flags: view.getUint16(at + 8, true), method: view.getUint16(at + 10, true), crc: view.getUint32(at + 16, true), size: view.getUint32(at + 20, true), at: view.getUint32(at + 42, true) });
    at += 46 + name + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  let left = MAX_UNPACKED;
  return {
    names: [...entries.keys()],
    has: (name) => entries.has(name.toLowerCase()),
    async text(name) {
      const e = entries.get(name.toLowerCase());
      if (!e) throw damaged(`"${name.slice(0, 80)}" is missing`);
      if (e.flags & 1) throw new SheetError(LOCKED);
      if (e.at + 30 > bytes.length || view.getUint32(e.at, true) !== 0x04034b50) throw damaged('a part is missing');
      const start = e.at + 30 + view.getUint16(e.at + 26, true) + view.getUint16(e.at + 28, true);
      if (start + e.size > bytes.length) throw damaged('a part is cut off');
      const packed = bytes.subarray(start, start + e.size);
      if (e.method !== 0 && e.method !== 8) throw damaged('unknown packing');
      const data = e.method === 0 ? packed : await inflate(packed, left).catch(() => { throw damaged('a part cannot be unpacked'); });
      if (!data || data.length > left) throw new SheetError(`The file is larger than ${MAX_UNPACKED / MB} MB when unpacked. ${COPY}`);
      left -= data.length;
      if (crc32(data) !== e.crc) throw damaged('a part has changed');
      return decode(data);
    },
  };
}

// ---------- xlsx ----------

const LOCKED = 'The file has a password. In Excel, open File > Info > Protect Workbook > Encrypt with Password, clear the password, save, and try again.';
const ENTITIES = new Map([['lt', '<'], ['gt', '>'], ['amp', '&'], ['quot', '"'], ['apos', "'"]]);
/** Only the five names of XML and numbers. Names that a file defines itself are not looked up. */
const unescape = (s: string) => (s.includes('&') ? s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]{2,4}));/gi, (all, hex, dec, name) => {
  if (name) return ENTITIES.get(name) ?? all;
  const code = hex ? parseInt(hex, 16) : Number(dec);
  return code <= 0x10ffff ? String.fromCodePoint(code) : all;
}) : s);
/** Excel writes control characters as _x000D_. */
const unescapeText = (s: string) => unescape(s).replace(/_x([0-9a-f]{4})_/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

interface Tag { name: string; attrs: string; close: boolean; /** <a/> */ self: boolean; /** Text right before this tag. */ text: string }
/** Walks through the tags once, from start to end. */
function* tags(xml: string): Generator<Tag> {
  let text = '';
  for (let i = 0; ;) {
    const lt = xml.indexOf('<', i);
    if (lt < 0) return;
    text += unescapeText(xml.slice(i, lt));
    const upTo = (mark: string, from: number) => { const at = xml.indexOf(mark, from); if (at < 0) throw damaged('its XML is cut off'); return at; };
    if (xml.startsWith('<!--', lt)) { i = upTo('-->', lt + 4) + 3; continue; }
    if (xml.startsWith('<![CDATA[', lt)) { const end = upTo(']]>', lt + 9); text += xml.slice(lt + 9, end); i = end + 3; continue; }
    if (xml.startsWith('<?', lt)) { i = upTo('?>', lt + 2) + 2; continue; }
    // A spreadsheet never defines its own entities; a file that does wants to do harm.
    if (xml[lt + 1] === '!') throw damaged('it has a DOCTYPE');
    let end = lt + 1;
    for (; xml[end] !== '>'; end++) {
      if (end >= xml.length) throw damaged('its XML is cut off');
      if (xml[end] === '"' || xml[end] === "'") end = upTo(xml[end], end + 1);
    }
    const close = xml[lt + 1] === '/';
    const self = xml[end - 1] === '/';
    let nameEnd = lt + 1 + Number(close);
    const nameStart = nameEnd;
    while (nameEnd < end && !' \t\r\n/'.includes(xml[nameEnd])) nameEnd++;
    const name = xml.slice(nameStart, nameEnd);
    yield { name: name.slice(name.indexOf(':') + 1), attrs: xml.slice(nameEnd, end), close, self, text };
    text = '';
    i = end + 1;
  }
}
const ATTRS = Object.fromEntries(['r', 't', 'name', 'Id', 'Type', 'Target', 'TargetMode'].map((n) => [n, new RegExp(`\\s${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`)]));
ATTRS.rid = /\s[\w-]{1,40}:id\s*=\s*(?:"([^"]*)"|'([^']*)')/;
const attr = (tag: Tag, name: string) => { const m = ATTRS[name].exec(tag.attrs); return m ? unescape(m[1] ?? m[2]) : ''; };

interface Relation { id: string; type: string; path: string }
/** Which part a part points to. Addresses outside the file are left out. */
async function relations(zip: Zip, path: string): Promise<Relation[]> {
  const cut = path.lastIndexOf('/') + 1;
  const file = `${path.slice(0, cut)}_rels/${path.slice(cut)}.rels`;
  const found: Relation[] = [];
  for (const tag of tags(await zip.text(file))) {
    if (tag.name !== 'Relationship' || tag.close || attr(tag, 'TargetMode') === 'External') continue;
    if (found.length >= MAX_ENTRIES) throw damaged('too many links between its parts');
    const target = attr(tag, 'Target');
    const url = URL.canParse(target, `http://file/${path}`) ? new URL(target, `http://file/${path}`) : null;
    if (url) found.push({ id: attr(tag, 'Id'), type: attr(tag, 'Type').split('/').at(-1)!, path: decodeURI(url.pathname).slice(1) });
  }
  return found;
}

/** Text of each <si>. Reading aids for Japanese (<rPh>) are not part of it. */
function readStrings(xml: string): string[] {
  const strings: string[] = [];
  let value = '', aid = false;
  for (const tag of tags(xml)) {
    if (tag.name === 'rPh') aid = !tag.close && !tag.self;
    else if (tag.name === 't' && tag.close && !aid) value += tag.text;
    else if (tag.name === 'si' && (tag.close || tag.self)) {
      if (strings.length >= MAX_CELLS) throw tooManyCells();
      strings.push(cell(value));
      value = '';
    }
  }
  return strings;
}

function column(ref: string): number {
  let n = 0;
  for (let i = 0; i < 4; i++) { const c = ref.charCodeAt(i) - 64; if (!(c >= 1 && c <= 26)) break; n = n * 26 + c; }
  return n - 1;
}

function readRows(xml: string, strings: string[], budget: { cells: number }): string[][] {
  const rows: string[][] = [];
  let row = -1, col = -1, count = 0, type = '', value = '', aid = false;
  const put = () => {
    if (type === 's' && value) {
      const shared = strings[Number(value)];
      if (shared === undefined) throw damaged('a text is missing');
      value = shared;
    } else if (type === 'b') value = value === '1' ? 'TRUE' : value === '0' ? 'FALSE' : value;
    else if ((type === '' || type === 'n') && value.trim() && Number.isFinite(Number(value))) value = String(Number(value));
    value = cell(value);
    if (!value) return;
    if (row >= MAX_ROWS) throw new SheetError(`The table has more than ${MAX_ROWS} rows. ${COPY}`);
    if (col >= MAX_COLUMNS) throw new SheetError(`The table has more than ${MAX_COLUMNS} columns. ${COPY}`);
    (rows[row] ??= [])[col] = value;
  };
  for (const tag of tags(xml)) {
    if (tag.name === 'row' && !tag.close) {
      if (++count > MAX_CELLS) throw tooManyCells();
      const r = Number(attr(tag, 'r'));
      row = Number.isInteger(r) && r > 0 ? r - 1 : row + 1;
      col = -1;
    } else if (tag.name === 'c') {
      if (tag.close) { put(); continue; }
      if (++count > MAX_CELLS) throw tooManyCells();
      const at = column(attr(tag, 'r'));
      col = at >= 0 ? at : col + 1;
      type = attr(tag, 't');
      value = '';
      if (row < 0) row = 0;
    } else if (tag.name === 'rPh') aid = !tag.close && !tag.self;
    // <f> is the formula itself; its result is in <v>.
    else if (tag.close && (tag.name === 'v' || (tag.name === 't' && !aid))) value += tag.text;
  }
  return tidy(rows, budget);
}

async function readXlsx(bytes: Uint8Array): Promise<Sheet[]> {
  const zip = openZip(bytes);
  if (zip.has('mimetype') && zip.has('content.xml')) throw new SheetError('This is an OpenDocument file (.ods). In LibreOffice, choose File > Save As, pick "Excel 2007-365 (.xlsx)", and try again.');
  if (zip.names.some((n) => n.endsWith('.iwa') || n === 'index.zip')) throw new SheetError('This is a Numbers file. In Numbers, choose File > Export To > Excel, and try again.');
  if (zip.has('xl/workbook.bin')) throw new SheetError('This is a binary Excel file (.xlsb). In Excel, choose File > Save As, pick "Excel Workbook (.xlsx)", and try again.');
  if (!zip.has('_rels/.rels')) throw new SheetError('This is a zip file, not a spreadsheet. Unpack it first, then choose the .xlsx or .csv file inside.');
  if (typeof DecompressionStream === 'undefined') throw new SheetError('This browser is too old for .xlsx files. Use the newest Chrome, or save the table as .csv.');
  const book = (await relations(zip, '')).find((r) => r.type === 'officeDocument')?.path;
  if (!book) throw damaged('the workbook is missing');
  const parts = await relations(zip, book);
  const list: { name: string; id: string }[] = [];
  for (const tag of tags(await zip.text(book))) {
    if (tag.name !== 'sheet' || tag.close) continue;
    if (list.length >= MAX_SHEETS) throw new SheetError(`The file has more than ${MAX_SHEETS} sheets. ${COPY}`);
    list.push({ name: cell(attr(tag, 'name')), id: attr(tag, 'rid') });
  }
  if (!list.length) throw new SheetError('This is not a spreadsheet, or it has no sheets. Choose an .xlsx or .csv file.');
  const shared = parts.find((r) => r.type === 'sharedStrings')?.path;
  const strings = shared ? readStrings(await zip.text(shared)) : [];
  const sheets: Sheet[] = [];
  const budget = { cells: MAX_CELLS };
  for (const { name, id } of list) {
    const part = parts.find((r) => r.id === id);
    if (part && part.type !== 'worksheet') continue; // a chart on its own sheet
    if (!part) throw damaged(`sheet "${name}" is missing`);
    sheets.push({ name, rows: readRows(await zip.text(part.path), strings, budget) });
  }
  return sheets;
}

// ---------- files ----------

/** The kind of file follows from its content; the name only helps with the message. */
export async function readSheets(fileName: string, bytes: Uint8Array): Promise<Sheet[]> {
  const label = fileName.length > 60 ? `${fileName.slice(0, 57)}...` : fileName;
  try {
    if (!bytes.length) throw new SheetError('The file is empty. Export or download it again.');
    if (bytes.length > MAX_FILE) throw new SheetError(`The file is larger than ${MAX_FILE / MB} MB. ${COPY}`);
    const starts = (...b: number[]) => b.every((v, i) => bytes[i] === v);
    const extension = /\.(\w{1,8})$/.exec(fileName)?.[1].toLowerCase() ?? '';
    let sheets: Sheet[];
    if (starts(0x50, 0x4b)) sheets = await readXlsx(bytes);
    else if (starts(0xd0, 0xcf, 0x11, 0xe0)) {
      // Excel puts a workbook with a password in the old container.
      const locked = new TextDecoder('latin1').decode(bytes).includes([...'EncryptedPackage'].join('\0'));
      throw new SheetError(locked ? LOCKED : 'This is an old Excel file (.xls), or it has a password. In Excel, choose File > Save As, pick "Excel Workbook (.xlsx)" without a password, and try again.');
    } else if (['xlsx', 'xlsm', 'xlsb', 'ods', 'numbers'].includes(extension)) throw damaged(`it is not a real .${extension} file`);
    else sheets = [{ name: cell(fileName.replace(/\.\w{1,8}$/, '')) || 'Sheet', rows: parseText(decode(bytes)) }];
    sheets = sheets.filter((s) => s.rows.length);
    if (!sheets.length) throw new SheetError('There is nothing in the file. Fill in the table, save, and try again.');
    return sheets;
  } catch (err) {
    const known = err instanceof SheetError ? err : damaged('it cannot be read');
    throw new SheetError(`${label}: ${known.message}`, { cause: err });
  }
}
