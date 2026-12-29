/** Downloads card lists into data/cards. `--images` also stores legend, hero and battlefield images. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { readJson, writeAtomic } from '../server/files.ts';
import { Cards, IMPORT_VERSION, USER_AGENT, cutoutName, sniff, type CatalogCard } from '../server/cards.ts';

const dataDir = process.env.OVERLAY_DATA ?? join(import.meta.dirname, '..', 'data');
const out = join(dataDir, 'cards');
mkdirSync(out, { recursive: true });

/** The largest list is about 30 MB. A source that never stops must not fill the memory. */
const MAX_BYTES = 200 * 1024 * 1024;
async function read(url: string, res: Response, onPart?: () => void) {
  if (!res.ok || !res.body) throw new Error(`${url}: ${res.status}`);
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of res.body) { if ((size += part.length) > MAX_BYTES) throw new Error(`${url}: too large`); parts.push(part); onPart?.(); }
  return Buffer.concat(parts);
}
const get = async (url: string) => read(url, await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(90_000) }));
const json = async (url: string): Promise<any> => JSON.parse((await get(url)).toString('utf8'));

/** Large sources can be very slow: wait while data keeps flowing, stop after 30 silent seconds. */
async function text(url: string) {
  const stop = new AbortController();
  let idle = setTimeout(() => stop.abort(), 30_000);
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.any([stop.signal, AbortSignal.timeout(480_000)]) });
  try {
    return (await read(url, res, () => { clearTimeout(idle); idle = setTimeout(() => stop.abort(), 30_000); })).toString('utf8');
  } finally { clearTimeout(idle); }
}

interface RbRow { code: string; name: string; type: string; set: string; image: string; artist?: string; rank: number; colors: string[] }

/** Domain logos come from the official gallery. */
const riftboundIcons: Record<string, string> = {};

/** Riot's official gallery gets new sets sooner than Riftcodex. */
async function officialGallery(): Promise<RbRow[]> {
  const html = await text('https://riftbound.leagueoflegends.com/en-us/card-gallery/');
  const data = html.match(/<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s)?.[1];
  if (!data) throw new Error('the official gallery format has changed');
  const items: any[] = JSON.parse(data).props.pageProps.page.blades.flatMap((b: any) => b.cards?.items ?? []);
  return items.flatMap((c): RbRow[] => {
    if (!c.cardImage?.url || c.cardType?.superType?.some((t: any) => t.id === 'token')) return [];
    // Riot has not given some cards a type yet; they are included as plain cards.
    const type = c.cardType?.type?.[0]?.label ?? 'Card';
    const champion = type === 'Legend' ? c.tags?.tags?.at(-1) : null;
    const domains: any[] = c.domain?.values ?? [];
    for (const d of domains) if (d.icon?.url && /^[a-z]+$/.test(d.id)) riftboundIcons[d.id] = d.icon.url;
    const [number, total] = c.publicCode.split('-')[1].split('/');
    return [{
      code: c.publicCode.toLowerCase().replace('/', '-'), name: champion ? `${champion} - ${c.name}` : c.name, type,
      set: c.set.value.label, image: c.cardImage.url, artist: c.illustrator?.values?.[0]?.label, colors: domains.map((d) => d.id),
      rank: (number.includes('*') ? 8 : 0) + (parseInt(number) > Number(total) ? 4 : 0),
    }];
  });
}

async function riftcodex(): Promise<RbRow[]> {
  const raw: any[] = [];
  for (let page = 1, pages = 1; page <= pages; page++) {
    const d = await json(`https://api.riftcodex.com/cards?size=100&page=${page}`);
    pages = d.pages;
    raw.push(...d.items);
  }
  return raw.filter((c) => c.media?.image_url).map((c) => ({
    code: c.riftbound_id, name: c.name.split(' (')[0], type: c.classification.type, set: c.set.label, image: c.media.image_url, artist: c.media.artist, colors: (c.classification.domain ?? []).map((d: string) => d.toLowerCase()),
    // Prefer the regular printing, then the name that includes the champion.
    rank: (c.metadata.signature ? 8 : 0) + (c.metadata.overnumbered ? 4 : 0) + (c.metadata.alternate_art ? 2 : 0) + (c.classification.type === 'Legend' && !c.name.includes(' - ') ? 1 : 0),
  }));
}

/** Games where one source failed; retried the next time the app starts. */
const partial = new Set<string>();

async function riftbound(): Promise<CatalogCard[]> {
  const results = await Promise.allSettled([riftcodex(), officialGallery()]);
  const [codex, official] = results.map((r, i) => {
    if (r.status === 'fulfilled') return r.value;
    console.warn(`  Riftbound: ${['Riftcodex', 'the official gallery'][i]} is not available (${r.reason.message})`);
    partial.add('riftbound');
    return [];
  });
  const known = new Set(codex.map((c) => c.code));
  const best = new Map<string, { rank: number; card: CatalogCard }>();
  for (const c of [...codex, ...official.filter((c) => !known.has(c.code))]) {
    if (c.type === 'Rune') continue;
    // Some legends are listed twice: "Ambessa - Matriarch of War" and "Matriarch of War".
    const id = `${c.type}:${c.type === 'Legend' ? c.name.split(' - ').at(-1) : c.name}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const prev = best.get(id);
    const name = (prev && c.type === 'Legend' && prev.card.name.length > c.name.length ? prev.card.name : c.name).replace(/^Yordle, /, '');
    const card: CatalogCard = {
      id, name, detail: `${c.type} · ${c.set}`, source: c.image, credit: c.artist, colors: c.colors.length ? c.colors : ['colorless'],
      kind: c.type === 'Legend' ? 'character' : c.type === 'Battlefield' ? 'battlefield' : 'card',
    };
    if (!prev || c.rank < prev.rank) best.set(id, { rank: c.rank, card });
    else prev.card.name = name;
  }
  await icons('riftbound', riftboundIcons);
  if (!best.size) return [];
  // One source failed: cards imported earlier must not disappear.
  if (partial.has('riftbound')) for (const c of readJson<CatalogCard[]>(join(out, 'riftbound.json'), [])) if (!best.has(c.id)) best.set(c.id, { rank: 0, card: c });
  return [...best.values()].map((b) => b.card);
}

const FAB_REPO = 'the-fab-cube/flesh-and-blood-cards';

/** New sets live on separate branches for months, so all branches are merged. */
async function fab(): Promise<CatalogCard[]> {
  const extra = await json(`https://api.github.com/repos/${FAB_REPO}/branches?per_page=100`).then(
    (list: any[]) => list.map((b) => b.name).filter((n) => n !== 'develop' && n !== 'main'),
    (err) => { console.warn('  FAB: could not read the list of new sets,', err.message); return []; },
  );
  const found = new Map<string, CatalogCard>();
  for (const branch of ['develop', ...extra]) {
    let raw: any[];
    try { raw = await json(`https://raw.githubusercontent.com/${FAB_REPO}/${encodeURIComponent(branch)}/json/english/card.json`); }
    catch (err) { if (branch === 'develop') throw err; console.warn(`  FAB: skipped ${branch},`, (err as Error).message); continue; }
    for (const c of raw) {
      const p = c.printings.find((x: any) => x.image_url);
      if (!p || found.has(c.unique_id)) continue;
      const pitch = { 1: ' (red)', 2: ' (yellow)', 3: ' (blue)' }[c.pitch as string] ?? '';
      found.set(c.unique_id, { id: c.unique_id, name: c.name + pitch, kind: c.types.includes('Hero') ? 'character' : 'card', detail: c.type_text, source: p.image_url, credit: p.artists?.join(', '), colors: [{ 1: 'red', 2: 'yellow', 3: 'blue' }[c.pitch as string] ?? 'colorless'] });
    }
  }
  return [...found.values()];
}

const unxml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Japanese cards up to the latest set, plus the old English cards. The data comes from the Duel Masters Wiki. */
async function duelMasters(): Promise<CatalogCard[]> {
  const found = new Map<string, CatalogCard>();
  for (const file of ['1.ocg.xml', '0.tcg.xml']) {
    const xml = await text(`https://gitea.com/dabu/duelmasters-cockatrice/raw/branch/master/${file}`);
    for (const [, block] of xml.matchAll(/<card>(.*?)<\/card>/gs)) {
      const name = unxml(block.match(/<name>(.*?)<\/name>/s)?.[1] ?? '').trim();
      const id = `dm-${name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')}`.slice(0, 150);
      const source = unxml(block.match(/picurl="([^"]+)"/)?.[1] ?? '') || null;
      if (!name || found.has(id)) continue;
      const japanese = unxml(block.match(/\(([^()\n]*[\u3040-\u30ff\u4e00-\u9fff][^\n]*)\)<\/text>/)?.[1] ?? '');
      const colors = [...new Set((block.match(/<colors>(.*?)<\/colors>/)?.[1] ?? '').toLowerCase().match(/[wubrg]/g) ?? [])];
      const type = unxml(block.match(/<maintype>(.*?)<\/maintype>/)?.[1] ?? '');
      found.set(id, { id, name, kind: 'card', detail: [type, japanese].filter(Boolean).join(' · '), source, colors: colors.length ? colors : ['c'] });
    }
  }
  return [...found.values()];
}

/** Reads the JSON files in a tar archive: 512-byte headers, each followed by the file itself. */
function* tarJson(tar: Buffer): Generator<[string, any]> {
  for (let at = 0; at + 512 <= tar.length && tar[at]; ) {
    const name = tar.toString('utf8', at, at + 100).replace(/\0.*$/s, '');
    const size = parseInt(tar.toString('latin1', at + 124, at + 136), 8) || 0;
    if (name.endsWith('.json')) yield [name.slice(name.indexOf('/') + 1), JSON.parse(tar.toString('utf8', at + 512, at + 512 + size))];
    at += 512 + Math.ceil(size / 512) * 512;
  }
}

/** Every English card in one small download, newest sets first. */
async function pokemon(): Promise<CatalogCard[]> {
  const tar = gunzipSync(await get('https://codeload.github.com/PokemonTCG/pokemon-tcg-data/tar.gz/HEAD'), { maxOutputLength: 4 * MAX_BYTES });
  const files = new Map(tarJson(tar));
  const sets: any[] = [...files.get('sets/en.json')].sort((a, b) => b.releaseDate.localeCompare(a.releaseDate));
  return sets.flatMap((set) => (files.get(`cards/en/${set.id}.json`) ?? []).map((c: any): CatalogCard => ({
    id: c.id, name: c.name, kind: 'card', detail: `${c.supertype} · ${set.name} · ${c.number}/${set.printedTotal}`, source: c.images?.large ?? c.images?.small ?? null, credit: c.artist,
    colors: c.supertype === 'Pokémon' ? (c.types ?? ['Colorless']).map((t: string) => t.toLowerCase()) : ['trainer'],
  })));
}

/** One entry per card number, with the regular picture instead of the alternate arts. */
async function onePiece(): Promise<CatalogCard[]> {
  const lists: any[][] = await Promise.all(['allSetCards', 'allSTCards', 'allPromos'].map((l) => json(`https://optcgapi.com/api/${l}/`)));
  const found = new Map<string, { regular: boolean; card: CatalogCard }>();
  for (const c of lists.flat()) {
    const id = c.card_set_id;
    const regular = c.card_image_id === id;
    const prev = found.get(id);
    if (!id || (prev && (prev.regular || !regular))) continue;
    const life = Number(c.life);
    const colors = String(c.card_color ?? '').toLowerCase().split(/[ /]+/).filter((x) => /^(red|green|blue|purple|black|yellow)$/.test(x));
    found.set(id, { regular, card: {
      id, name: c.card_name.replace(/( \([^)]*\))+$/, ''), kind: c.card_type === 'Leader' ? 'character' : 'card', detail: `${id} · ${c.card_type}${colors.length ? ` · ${colors.join(' ')}` : ''}`,
      // The official site is faster and always has the regular picture, but misses some promos.
      source: id.startsWith('P-') && c.card_image ? c.card_image : `https://en.onepiece-cardgame.com/images/cardlist/card/${id}.png`, colors, ...(c.card_type === 'Leader' && life > 0 && life < 20 && { life }),
    } });
  }
  const cards = [...found.values()].map((f) => f.card);
  // A few promos have no picture anywhere.
  await Promise.all(cards.filter((c) => c.id.startsWith('P-') && c.source!.includes('onepiece-cardgame.com')).map(async (c) => {
    const res = await fetch(c.source!, { method: 'HEAD', headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (res?.status === 404) c.source = null;
  }));
  return cards;
}

async function gundam(): Promise<CatalogCard[]> {
  const raw = await json('https://raw.githubusercontent.com/deckodex/tcg-data/HEAD/data/gundam/cards.json');
  const list: any[] = Array.isArray(raw) ? raw : raw.cards;
  return list.filter((c) => !/RESOURCE/.test(c.type)).map((c) => {
    const p = c.prints?.find((x: any) => !x.isAltArt && x.imageUrl) ?? c.prints?.find((x: any) => x.imageUrl);
    const type = c.type.toLowerCase().replace('・', ' ').replace(/^ex /, 'EX ').replace(/^[a-z]/, (l: string) => l.toUpperCase());
    return { id: c.cardNumber, name: c.name, kind: 'card' as const, detail: `${c.cardNumber} · ${type}`, source: p?.imageUrl ?? null, colors: [/^[A-Z][a-z]+$/.test(c.color ?? '') ? c.color.toLowerCase() : 'colorless'] };
  });
}

/** From the least to the most special print of the same card. */
const HR_RARITIES = ['C', 'R', 'SR', 'GR', 'MR', 'UR', 'SEC'];
async function heroRush(): Promise<CatalogCard[]> {
  // One large request: smaller pages of this API can repeat one card and leave out another.
  const { list, total } = await json('https://server.marvelherorush.com/marvel/card/list?page=1&page_size=5000&language=en');
  if (!Array.isArray(list) || new Set(list.map((c: any) => c.id)).size !== total) throw new Error('the official card list is incomplete');
  const rank = (c: any) => HR_RARITIES.includes(c.rarity) ? HR_RARITIES.indexOf(c.rarity) : HR_RARITIES.length;
  const found = new Map<string, any>();
  for (const c of list) {
    // Rush Point cards only keep the score, and all share one name.
    if (c.card_type !== 'character' || c.name.trim() === 'RUSH POINT') continue;
    const prev = found.get(c.card_no);
    if (!prev || rank(c) < rank(prev)) found.set(c.card_no, c);
  }
  return [...found.values()].map((c) => {
    // Printed as 「The Devastator」Hulk; the hero comes first here, so lists sort by hero.
    const [, title, hero] = c.name.replace(/[\u200b-\u200d\ufeff]/g, '').match(/^「(.+?)」\s*(.+)$/) ?? [];
    const color = c.attribute.trim().toLowerCase();
    return {
      id: c.card_no, name: hero ? `${hero.trim()} - ${title.trim()}` : c.name.trim(), kind: 'card' as const, detail: `${c.card_no} · Level ${c.level} · ${color}`,
      source: c.image?.url ? `${c.image.url}?imageView2/2/w/960/q/80/format/webp/ignore-error/1` : null, colors: [color],
    };
  });
}

/** Special prints of cards that also have a regular one. */
const LORCANA_SPECIAL = ['Promo', 'Enchanted', 'Epic', 'Iconic'];
/** One entry per card. Reprints share a name, but sets can spell it with other capitals or apostrophes. */
async function lorcana(): Promise<CatalogCard[]> {
  const { results } = await json('https://api.lorcast.com/v0/sets');
  const found = new Map<string, { special: boolean; card: CatalogCard }>();
  for (const set of results) {
    // Grey "for beta test only" prints that no store plays with; they would come first in every search.
    if (set.name === 'Format Coconut') continue;
    // Lorcast asks for 50-100 ms between requests.
    await new Promise((r) => setTimeout(r, 100));
    for (const c of await json(`https://api.lorcast.com/v0/sets/${encodeURIComponent(set.code)}/cards`)) {
      const name = c.version ? `${c.name} - ${c.version}` : c.name;
      // Quotes stay: Ariel - "Spectacular Singer" is another card than Ariel - Spectacular Singer.
      const id = `lor-${name.toLowerCase().replace(/[^\p{L}\p{N}"]+/gu, '-')}`.slice(0, 150);
      const special = LORCANA_SPECIAL.includes(c.rarity);
      const prev = found.get(id);
      if (prev && (special || !prev.special)) continue;
      found.set(id, { special, card: {
        id, name, kind: 'card', detail: `${(c.type ?? []).join(' ')} · ${set.name} · ${c.collector_number}`, source: c.image_uris?.digital?.large ?? null, credit: c.illustrators?.join(', '),
        colors: (c.inks?.length ? c.inks : c.ink ? [c.ink] : []).map((i: string) => i.toLowerCase()),
      } });
    }
  }
  return [...found.values()].map((f) => f.card);
}

/** The whole list is one request of about 21 MB. Images are only downloaded when a card is seen, see OWN_COPY in server/cards.ts. */
async function yugioh(): Promise<CatalogCard[]> {
  const { data } = JSON.parse(await text('https://db.ygoprodeck.com/api/v7/cardinfo.php')) as { data: any[] };
  // "???" stands for a card that a player kept secret in a published deck list.
  return data.filter((c) => c.type !== 'Token' && c.type !== 'Skill Card' && c.name !== '???').map((c): CatalogCard => ({
    // The passcode is printed on the card with 8 digits.
    id: String(c.id), name: c.name, kind: 'card', detail: `${c.humanReadableCardType ?? c.type} · ${c.race} · ${String(c.id).padStart(8, '0')}`, source: c.card_images?.[0]?.image_url ?? null,
    colors: c.type === 'Spell Card' ? ['spell'] : c.type === 'Trap Card' ? ['trap'] : c.attribute ? [c.attribute.toLowerCase()] : [],
  }));
}

const BACKS: Record<string, string> = {
  riftbound: 'https://raw.githubusercontent.com/AmphiBlocks/Riftbound-TTS/HEAD/Sleeves/Riftbound_CardBack_Blue.png',
  fab: 'https://images.talishar.net/public/cardimages/english/CardBack.webp',
  mtg: 'https://backs.scryfall.io/large/0/a/0aeebaf5-8c7d-4636-9e82-8c27447861f7.jpg',
  'duel-masters': 'https://upload.wikimedia.org/wikipedia/en/b/b2/Duel_Masters_cardback.jpg',
  pokemon: 'https://tcg.pokemon.com/assets/img/global/tcg-card-back-2x.jpg',
  'one-piece': 'https://raw.githubusercontent.com/BAA-Studios/MOOgiwara/HEAD/client/public/cards/optcg_card_back.jpg',
  lorcana: 'https://upload.wikimedia.org/wikipedia/en/2/25/Lorcana_Card_Back.png',
  yugioh: 'https://images.ygoprodeck.com/images/cards/back_high.jpg',
};

const wiki = (path: string) => `https://static.wikia.nocookie.net/duelmasters/images/${path}/revision/latest/scale-to-width-down/128`;
const DM_ICONS = { w: wiki('a/a6/Light.png'), u: wiki('9/9d/Water.png'), b: wiki('c/c0/Darkness.png'), r: wiki('3/30/Fire.png'), g: wiki('a/a7/Nature.png'), c: wiki('3/3c/Zero.png') };
const MTG_ICONS = Object.fromEntries([...'wubrgc'].map((c) => [c, `https://svgs.scryfall.io/card-symbols/${c.toUpperCase()}.svg`]));

const PK_ICONS = Object.fromEntries(Object.entries({ grass: 'grass', fire: 'fire', water: 'water', lightning: 'electric', psychic: 'psychic', fighting: 'fighting', darkness: 'dark', metal: 'steel', dragon: 'dragon', fairy: 'fairy', colorless: 'normal' })
  .map(([id, file]) => [id, `https://raw.githubusercontent.com/partywhale/pokemon-type-icons/HEAD/icons/${file}.svg`]));

const YGO_ICONS = Object.fromEntries(Object.entries({ dark: 'd/de/DARK', light: '3/39/LIGHT', earth: 'a/a1/EARTH', water: '4/40/WATER', fire: 'd/d6/FIRE', wind: '0/01/WIND', divine: '7/7c/DIVINE', spell: '0/09/SPELL', trap: '2/28/TRAP' })
  .map(([id, path]) => [id, `https://img.yugipedia.com/${path}.svg`]));

/** Logos for the colour filter. If they fail, the app uses coloured circles. */
async function icons(game: string, urls: Record<string, string>) {
  mkdirSync(join(dataDir, 'icons'), { recursive: true });
  await Promise.all(Object.entries(urls).map(async ([id, url]) => {
    try {
      const bytes = await get(url);
      const ext = sniff(bytes) ?? (bytes.toString('utf8', 0, 300).includes('<svg') ? 'svg' : null);
      if (!ext) throw new Error('not an image');
      writeFileSync(join(dataDir, 'icons', `${game}-${id}.${ext}`), bytes);
    } catch (err) { console.warn(`  Logo ${game} ${id} failed:`, (err as Error).message); }
  }));
}

async function backs() {
  mkdirSync(join(dataDir, 'backs'), { recursive: true });
  await Promise.all(Object.entries(BACKS).map(async ([game, url]) => {
    try {
      const bytes = await get(url);
      const ext = sniff(bytes);
      if (!ext) throw new Error('not an image');
      writeFileSync(join(dataDir, 'backs', `${game}.${ext}`), bytes);
    } catch (err) { console.warn(`  Card back for ${game} failed, using a placeholder:`, (err as Error).message); }
  }));
}

const jobs = { riftbound, fab, 'duel-masters': duelMasters, pokemon, 'one-piece': onePiece, gundam, 'hero-rush': heroRush, lorcana, yugioh };
let failed = false;
const versionFile = join(out, 'versions.json');
const versions = readJson<Record<string, string>>(versionFile, {});
/** `npm run cards -- duel-masters` updates a single game. */
const only = process.argv.slice(2).filter((a) => a in jobs);
await Promise.all([backs(), icons('mtg', MTG_ICONS), icons('duel-masters', DM_ICONS), icons('pokemon', PK_ICONS), icons('yugioh', YGO_ICONS), ...Object.entries(jobs).filter(([game]) => !only.length || only.includes(game)).map(async ([game, run]) => {
  try {
    const list = await run();
    if (!list.length) throw new Error('empty list');
    // Image addresses that are malformed at the source count as no image.
    for (const c of list) if (c.source && !URL.canParse(c.source)) c.source = null;
    writeAtomic(join(out, `${game}.json`), list);
    if (partial.has(game)) failed = true;
    else versions[game] = IMPORT_VERSION;
    const n = (k: string) => list.filter((c) => c.kind === k).length;
    console.log(`${game}: ${list.length} cards, ${n('character')} legend/hero/leader, ${n('battlefield')} battlefield`);
  } catch (err) {
    failed = true;
    console.error(`${game} failed, existing data kept:`, (err as Error).message);
  }
})]);
// The launcher re-imports only games that are not on the latest version.
writeAtomic(versionFile, versions);

if (process.argv.includes('--images')) {
  const cards = new Cards(dataDir);
  const todo: ['riftbound' | 'fab' | 'one-piece', string, string][] = [];
  const legends: { name: string; image: string; cutout: string }[] = [];
  for (const game of ['riftbound', 'fab', 'one-piece'] as const)
    for (const kind of ['character', 'battlefield'] as const) for (const c of await cards.search(game, '', kind)) if (c.image && !c.id.startsWith('upload-')) todo.push([game, c.id, c.name]);
  const total = todo.length;
  let missing = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let t = todo.shift(); t; t = todo.shift()) {
      const [file] = await Promise.all([cards.image(t[0], t[1]), cards.image(t[0], t[1], true)]);
      if (!file) missing++;
      else if (t[0] === 'riftbound' && t[1].startsWith('legend-')) legends.push({ name: t[2], image: file, cutout: cutoutName(t[1]) });
    }
  }));
  writeFileSync(join(out, 'legend-images.json'), JSON.stringify(legends, null, 1));
  console.log(`Images: ${total - missing}/${total} stored`);
  if (missing) failed = true;
}
process.exit(failed ? 1 : 0);
