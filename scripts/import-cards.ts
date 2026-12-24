/** Mengunduh daftar kartu ke data/cards. `--images` juga menyimpan gambar legend, hero, dan battlefield. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cards, IMPORT_VERSION, USER_AGENT, cutoutName, sniff, type CatalogCard } from '../server/cards.ts';

const dataDir = process.env.OVERLAY_DATA ?? join(import.meta.dirname, '..', 'data');
const out = join(dataDir, 'cards');
mkdirSync(out, { recursive: true });

async function get(url: string) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res;
}
const json = async (url: string): Promise<any> => (await get(url)).json();
const text = async (url: string) => (await get(url)).text();

interface RbRow { code: string; name: string; type: string; set: string; image: string; artist?: string; rank: number }

/** Galeri resmi Riot memuat set terbaru lebih cepat daripada Riftcodex. */
async function officialGallery(): Promise<RbRow[]> {
  const html = await text('https://riftbound.leagueoflegends.com/en-us/card-gallery/');
  const data = html.match(/<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s)?.[1];
  if (!data) throw new Error('format galeri resmi berubah');
  const items: any[] = JSON.parse(data).props.pageProps.page.blades.flatMap((b: any) => b.cards?.items ?? []);
  return items.flatMap((c): RbRow[] => {
    if (!c.cardImage?.url || c.cardType?.superType?.some((t: any) => t.id === 'token')) return [];
    // Sebagian kartu belum diberi jenis oleh Riot; tetap dimasukkan sebagai kartu biasa.
    const type = c.cardType?.type?.[0]?.label ?? 'Card';
    const champion = type === 'Legend' ? c.tags?.tags?.at(-1) : null;
    const [number, total] = c.publicCode.split('-')[1].split('/');
    return [{
      code: c.publicCode.toLowerCase().replace('/', '-'), name: champion ? `${champion} - ${c.name}` : c.name, type,
      set: c.set.value.label, image: c.cardImage.url, artist: c.illustrator?.values?.[0]?.label,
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
    code: c.riftbound_id, name: c.name.split(' (')[0], type: c.classification.type, set: c.set.label, image: c.media.image_url, artist: c.media.artist,
    // Pilih cetakan biasa, lalu nama yang memuat nama champion.
    rank: (c.metadata.signature ? 8 : 0) + (c.metadata.overnumbered ? 4 : 0) + (c.metadata.alternate_art ? 2 : 0) + (c.classification.type === 'Legend' && !c.name.includes(' - ') ? 1 : 0),
  }));
}

async function riftbound(): Promise<CatalogCard[]> {
  const results = await Promise.allSettled([riftcodex(), officialGallery()]);
  const [codex, official] = results.map((r, i) => {
    if (r.status === 'fulfilled') return r.value;
    console.warn(`  Riftbound: ${['Riftcodex', 'galeri resmi'][i]} tidak tersedia (${r.reason.message})`);
    return [];
  });
  const known = new Set(codex.map((c) => c.code));
  const best = new Map<string, { rank: number; card: CatalogCard }>();
  for (const c of [...codex, ...official.filter((c) => !known.has(c.code))]) {
    if (c.type === 'Rune') continue;
    // Sebagian legend tercatat dua kali: "Ambessa - Matriarch of War" dan "Matriarch of War".
    const id = `${c.type}:${c.type === 'Legend' ? c.name.split(' - ').at(-1) : c.name}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const prev = best.get(id);
    const name = (prev && c.type === 'Legend' && prev.card.name.length > c.name.length ? prev.card.name : c.name).replace(/^Yordle, /, '');
    const card: CatalogCard = {
      id, name, detail: `${c.type} · ${c.set}`, source: c.image, credit: c.artist,
      kind: c.type === 'Legend' ? 'character' : c.type === 'Battlefield' ? 'battlefield' : 'card',
    };
    if (!prev || c.rank < prev.rank) best.set(id, { rank: c.rank, card });
    else prev.card.name = name;
  }
  return [...best.values()].map((b) => b.card);
}

const FAB_REPO = 'the-fab-cube/flesh-and-blood-cards';

/** Set baru dikerjakan di branch terpisah selama berbulan-bulan, jadi semua branch digabung. */
async function fab(): Promise<CatalogCard[]> {
  const extra = await json(`https://api.github.com/repos/${FAB_REPO}/branches?per_page=100`).then(
    (list: any[]) => list.map((b) => b.name).filter((n) => n !== 'develop' && n !== 'main'),
    (err) => { console.warn('  FAB: daftar set terbaru tidak terbaca,', err.message); return []; },
  );
  const found = new Map<string, CatalogCard>();
  for (const branch of ['develop', ...extra]) {
    let raw: any[];
    try { raw = await json(`https://raw.githubusercontent.com/${FAB_REPO}/${encodeURIComponent(branch)}/json/english/card.json`); }
    catch (err) { if (branch === 'develop') throw err; console.warn(`  FAB: ${branch} dilewati,`, (err as Error).message); continue; }
    for (const c of raw) {
      const p = c.printings.find((x: any) => x.image_url);
      if (!p || found.has(c.unique_id)) continue;
      const pitch = { 1: ' (merah)', 2: ' (kuning)', 3: ' (biru)' }[c.pitch as string] ?? '';
      found.set(c.unique_id, { id: c.unique_id, name: c.name + pitch, kind: c.types.includes('Hero') ? 'character' : 'card', detail: c.type_text, source: p.image_url, credit: p.artists?.join(', ') });
    }
  }
  return [...found.values()];
}

const unxml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Kartu Jepang sampai set terbaru, ditambah kartu Inggris lama. Datanya berasal dari Duel Masters Wiki. */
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
      const type = unxml(block.match(/<maintype>(.*?)<\/maintype>/)?.[1] ?? '');
      found.set(id, { id, name, kind: 'card', detail: [type, japanese].filter(Boolean).join(' · '), source });
    }
  }
  return [...found.values()];
}

const BACKS: Record<string, string> = {
  riftbound: 'https://raw.githubusercontent.com/AmphiBlocks/Riftbound-TTS/HEAD/Sleeves/Riftbound_CardBack_Blue.png',
  fab: 'https://images.talishar.net/public/cardimages/english/CardBack.webp',
  mtg: 'https://backs.scryfall.io/large/0/a/0aeebaf5-8c7d-4636-9e82-8c27447861f7.jpg',
  'duel-masters': 'https://upload.wikimedia.org/wikipedia/en/b/b2/Duel_Masters_cardback.jpg',
};

async function backs() {
  mkdirSync(join(dataDir, 'backs'), { recursive: true });
  await Promise.all(Object.entries(BACKS).map(async ([game, url]) => {
    try {
      const bytes = Buffer.from(await (await get(url)).arrayBuffer());
      const ext = sniff(bytes);
      if (!ext) throw new Error('bukan gambar');
      writeFileSync(join(dataDir, 'backs', `${game}.${ext}`), bytes);
    } catch (err) { console.warn(`  Belakang kartu ${game} gagal, memakai gambar pengganti:`, (err as Error).message); }
  }));
}

const jobs = { riftbound, fab, 'duel-masters': duelMasters };
let failed = false;
await Promise.all([backs(), ...Object.entries(jobs).map(async ([game, run]) => {
  try {
    const list = await run();
    if (!list.length) throw new Error('daftar kosong');
    writeFileSync(join(out, `${game}.json`), JSON.stringify(list));
    const n = (k: string) => list.filter((c) => c.kind === k).length;
    console.log(`${game}: ${list.length} kartu, ${n('character')} legend/hero, ${n('battlefield')} battlefield`);
  } catch (err) {
    failed = true;
    console.error(`${game} gagal, data lama tidak diubah:`, (err as Error).message);
  }
})]);
// Launcher mengimpor ulang bila versi ini berubah.
if (!failed) writeFileSync(join(out, 'version'), IMPORT_VERSION);

if (process.argv.includes('--images')) {
  const cards = new Cards(dataDir);
  const todo: ['riftbound' | 'fab', string, string][] = [];
  const legends: { name: string; image: string; cutout: string }[] = [];
  for (const game of ['riftbound', 'fab'] as const)
    for (const kind of ['character', 'battlefield'] as const) for (const c of await cards.search(game, '', kind)) if (!c.id.startsWith('upload-')) todo.push([game, c.id, c.name]);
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
  console.log(`Gambar: ${total - missing}/${total} tersimpan`);
  if (missing) failed = true;
}
process.exit(failed ? 1 : 0);
