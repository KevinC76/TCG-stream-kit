/** Mengunduh daftar kartu ke data/cards. `--images` juga menyimpan gambar legend, hero, dan battlefield. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cards, USER_AGENT, cutoutName, type CatalogCard } from '../server/cards.ts';

const dataDir = process.env.OVERLAY_DATA ?? join(import.meta.dirname, '..', 'data');
const out = join(dataDir, 'cards');
mkdirSync(out, { recursive: true });

async function json(url: string): Promise<any> {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

async function riftbound(): Promise<CatalogCard[]> {
  const raw: any[] = [];
  for (let page = 1, pages = 1; page <= pages; page++) {
    const d = await json(`https://api.riftcodex.com/cards?size=100&page=${page}`);
    pages = d.pages;
    raw.push(...d.items);
  }
  const best = new Map<string, { rank: number; card: CatalogCard }>();
  for (const c of raw) {
    if (c.classification.type === 'Rune' || !c.media?.image_url) continue;
    const type: string = c.classification.type;
    const name = c.name.split(' (')[0];
    // Sebagian legend tercatat dua kali: "Ambessa - Matriarch of War" dan "Matriarch of War".
    const id = `${type}:${type === 'Legend' ? name.split(' - ').at(-1) : name}`.toLowerCase();
    const m = c.metadata;
    // Pilih cetakan biasa, lalu nama yang memuat nama champion.
    const rank = (m.signature ? 8 : 0) + (m.overnumbered ? 4 : 0) + (m.alternate_art ? 2 : 0) + (type === 'Legend' && !name.includes(' - ') ? 1 : 0);
    const prev = best.get(id);
    const label = prev && type === 'Legend' && prev.card.name.length > name.length ? prev.card.name : name;
    const card: CatalogCard = {
      id: id.replace(/[^a-z0-9]+/g, '-'), name: label, detail: `${type} · ${c.set.label}`, source: c.media.image_url, credit: c.media.artist,
      kind: type === 'Legend' ? 'character' : type === 'Battlefield' ? 'battlefield' : 'card',
    };
    if (!prev || rank < prev.rank) best.set(id, { rank, card });
    else prev.card.name = label;
  }
  return [...best.values()].map((b) => b.card);
}

async function fab(): Promise<CatalogCard[]> {
  const raw: any[] = await json('https://raw.githubusercontent.com/the-fab-cube/flesh-and-blood-cards/develop/json/english/card.json');
  return raw.flatMap((c): CatalogCard[] => {
    const p = c.printings.find((x: any) => x.image_url);
    if (!p) return [];
    const pitch = { 1: ' (merah)', 2: ' (kuning)', 3: ' (biru)' }[c.pitch as string] ?? '';
    return [{ id: c.unique_id, name: c.name + pitch, kind: c.types.includes('Hero') ? 'character' : 'card', detail: c.type_text, source: p.image_url, credit: p.artists?.join(', ') }];
  });
}

async function duelMasters(): Promise<CatalogCard[]> {
  const { cards } = await json('https://raw.githubusercontent.com/Latepate64/duel-masters-json/master/DuelMastersCards.json');
  return cards.map((c: any) => ({
    id: `dm-${c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name: c.name, kind: 'card',
    detail: [c.type, (c.civilizations ?? []).join('/')].filter(Boolean).join(' · '), source: null,
  }));
}

const jobs = { riftbound, fab, 'duel-masters': duelMasters };
let failed = false;
await Promise.all(Object.entries(jobs).map(async ([game, run]) => {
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
}));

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
