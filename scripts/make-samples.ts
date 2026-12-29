/**
 * Writes the sample tournament files: node scripts/make-samples.ts
 * They are templates for organisers and test data at the same time. Players and numbers are invented; the decks exist.
 * Running it again gives the same bytes, so the parts of the .xlsx are stored without compression.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
import { GAME_IDS, type GameId } from '../shared/game.ts';
import { DECK_WORD } from '../shared/metagame.ts';

export const DECKS: Record<GameId, [deck: string, count: number][]> = {
  riftbound: [['Jinx - Loose Cannon', 8], ["Kai'Sa - Daughter of the Void", 7], ['Viktor - Herald of the Arcane', 6], ['Yasuo - Unforgiven', 5], ['Ahri - Nine-Tailed Fox', 5], ['Miss Fortune - Bounty Hunter', 4], ['Sett - The Boss', 3], ['Volibear - Relentless Storm', 3], ['Lee Sin - Blind Monk', 2], ['Teemo - Swift Scout', 2], ['Darius - Hand of Noxus', 1], ['Leona - Radiant Dawn', 1], ['Garen - Might of Demacia', 1]],
  fab: [['Kayo, Armed and Dangerous', 6], ['Aurora, Shooting Star', 6], ['Dash I/O', 5], ['Florian, Rotwood Harbinger', 4], ['Bravo, Showstopper', 4], ['Kano, Dracai of Aether', 3], ['Azalea, Ace in the Hole', 3], ['Dorinthea Ironsong', 2], ['Katsu, the Wanderer', 2], ['Prism, Awakener of Sol', 2], ['Fai, Rising Rebellion', 1], ['Rhinar, Reckless Rampage', 1], ['Victor Goldmane, High and Mighty', 1]],
  // Many Leaders share a name, so the card number says which one it is.
  'one-piece': [['Monkey.D.Luffy (OP05-060)', 11], ['Enel (OP05-098)', 9], ['Sakazuki (OP05-041)', 7], ['Shanks (OP09-001)', 7], ['Boa Hancock (OP07-038)', 6], ['Rob Lucci (OP07-079)', 5], ['Charlotte Katakuri (OP03-099)', 4], ['Roronoa Zoro (OP01-001)', 4], ['Marshall.D.Teach (OP09-081)', 3], ['Nami (OP03-040)', 3], ['Jewelry Bonney (OP07-019)', 2], ['Perona (OP06-021)', 2], ['Edward.Newgate (OP02-001)', 1]],
  mtg: [['Mono-Red Aggro', 9], ['Azorius Control', 7], ['Izzet Prowess', 6], ['Golgari Midrange', 6], ['Boros Energy', 5], ['Amulet Titan', 4], ['Eldrazi Tron', 4], ['Domain Zoo', 3], ['Dimir Murktide', 2], ['Living End', 1], ['Goblins', 1]],
  'duel-masters': [['Bolshack Dragon', 7], ['Bolmeteus Steel Dragon', 6], ['Alcadeias', 5], ['Ballom, Master of Death', 4], ['Dorballom', 4], ['Crystal Lancer', 3], ['Überdragon Jabaha', 2], ['Astral Reef', 1]],
  pokemon: [['Dragapult ex', 12], ['Gardevoir ex', 10], ['Charizard ex', 9], ['Gholdengo ex', 8], ['Raging Bolt ex', 6], ['Miraidon ex', 5], ['Archaludon ex', 4], ['Terapagos ex', 4], ['Lugia VSTAR', 3], ['Iron Thorns ex', 2], ['Snorlax', 1]],
  gundam: [['Wing Gundam', 7], ['Unicorn Gundam', 6], ['Gundam Aerial', 6], ['Freedom Gundam', 5], ['Sazabi', 4], ['Gundam Barbatos', 3], ['Nu Gundam', 2], ['Destiny Gundam', 2], ['Gundam Exia', 1]],
  'hero-rush': [['Iron Man', 7], ['Thor', 6], ['Hulk', 5], ['Black Panther', 4], ['Ultron', 4], ['Black Widow', 3], ['War Machine', 2], ['Silver Surfer', 1]],
  lorcana: [['Amber/Steel', 9], ['Amethyst/Sapphire', 8], ['Ruby/Sapphire', 7], ['Amber/Emerald', 5], ['Emerald/Steel', 5], ['Amethyst/Ruby', 4], ['Sapphire/Steel', 4], ['Amethyst/Steel', 3], ['Amber/Amethyst', 2], ['Emerald/Ruby', 1]],
  yugioh: [['Blue-Eyes', 8], ['Snake-Eye', 8], ['Ryzeal', 7], ['Maliss', 7], ['Yubel', 5], ['Labrynth', 5], ['Tenpai Dragon', 4], ['Sky Striker', 3], ['Branded Despia', 3], ['Kashtira', 2], ['Tearlaments', 2], ['Traptrix', 1], ['Runick Stun', 1]],
};
const TITLE = 'SAMPLE DATA - invented players and numbers, not a real event. Replace the rows below with your own.';

/** rows[0] is the title and rows[2] the heading. `sum`: the last row adds up the column above it. */
interface Table { sheet: string; widths: number[]; sum: boolean; rows: (string | number)[][] }

export function tables(game: GameId): { players: Table; decks: Table } {
  const word = DECK_WORD[game];
  const all = DECKS[game].flatMap(([deck, count]) => Array<string>(count).fill(deck));
  // Spreads the decks over the places, the same way every time. 37 shares no factor with a number of players used here.
  const players = all.map((_, i) => {
    const deck = all[(i * 37 + 5) % all.length];
    // Written in either order, because the order of the inks does not matter.
    return [i + 1, `Sample Player ${String(i + 1).padStart(2, '0')}`, ...(game === 'lorcana' ? (i % 3 ? deck.split('/') : deck.split('/').reverse()) : [deck])];
  });
  const top = [[TITLE], []];
  return {
    players: { sheet: 'Players', widths: game === 'lorcana' ? [8, 24, 16, 16] : [8, 24, 36], sum: false, rows: [...top, ['Rank', 'Player', ...(game === 'lorcana' ? ['Ink 1', 'Ink 2'] : [word])], ...players] },
    decks: { sheet: 'Decks', widths: [36, 10], sum: true, rows: [...top, [word, 'Count'], ...DECKS[game], ['Total', all.length]] },
  };
}

/** The mark at the start makes Excel read it as UTF-8. Line ends as Git stores them, so a rerun changes nothing. */
export const csv = (t: Table) => `\uFEFF${t.rows.map((r) => r.map((c) => (/[",\r\n]/.test(String(c)) ? `"${String(c).replaceAll('"', '""')}"` : c)).join(',')).join('\n')}\n`;

/** A zip file. Tests also use it to make broken and hostile ones. */
export function zip(files: Record<string, string | Uint8Array>, deflate = false): Buffer {
  const parts: Buffer[] = [], list: Buffer[] = [];
  let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content as string);
    const packed = deflate ? deflateRawSync(data) : data;
    const title = Buffer.from(name);
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0); // needs zip 2.0
    head.writeUInt16LE(0x0800, 2); // names are UTF-8
    head.writeUInt16LE(deflate ? 8 : 0, 4);
    head.writeUInt16LE(0x0021, 8); // 1 January 1980
    head.writeUInt32LE(crc32(data), 10);
    head.writeUInt32LE(packed.length, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt16LE(title.length, 22);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(at, 10);
    const local = Buffer.concat([Buffer.from('PK\x03\x04'), head, title, packed]);
    list.push(Buffer.concat([Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), head, place, title]));
    parts.push(local);
    at += local.length;
  }
  const size = list.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(list.length, 4);
  end.writeUInt16LE(list.length, 6);
  end.writeUInt32LE(size, 8);
  end.writeUInt32LE(at, 12);
  return Buffer.concat([...parts, ...list, Buffer.from('PK\x05\x06'), end]);
}

const xml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

export function xlsx(t: Table): Buffer {
  const last = t.rows.length;
  const rows = t.rows.map((row, i) => `<row r="${i + 1}">${row.map((value, c) => {
    const at = `r="${'ABCD'[c]}${i + 1}"${i === 0 || i === 2 ? ' s="1"' : ''}`;
    if (typeof value === 'string') return `<c ${at} t="inlineStr"><is><t>${xml(value)}</t></is></c>`;
    return `<c ${at}>${t.sum && i + 1 === last ? `<f>SUM(${'ABCD'[c]}4:${'ABCD'[c]}${last - 1})</f>` : ''}<v>${value}</v></c>`;
  }).join('')}</row>`).join('');
  return zip({
    '[Content_Types].xml': `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${TYPE}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/></Types>`,
    '_rels/.rels': `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="${t.sheet}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `${HEAD}<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    'xl/worksheets/sheet1.xml': `${HEAD}<worksheet xmlns="${MAIN}"><cols>${t.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows}</sheetData></worksheet>`,
  });
}

/** File name and content of every sample. */
export const samples = (): [string, string | Buffer][] => GAME_IDS.flatMap((game) => Object.entries(tables(game)).flatMap(([kind, table]): [string, string | Buffer][] => [[`${game}-${kind}.csv`, csv(table)], [`${game}-${kind}.xlsx`, xlsx(table)]]));

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const dir = join(import.meta.dirname, '..', 'web', 'public', 'samples');
  mkdirSync(dir, { recursive: true });
  for (const [name, content] of samples()) writeFileSync(join(dir, name), content);
  console.log(`${samples().length} files in ${dir}`);
}
