import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CardRef, GameId } from '../shared/game.ts';
import { moveFile, readJson } from './files.ts';

export type CardKind = 'character' | 'battlefield' | 'card' | 'back';
export interface CatalogCard { id: string; name: string; kind: CardKind; detail: string; source: string | null; credit?: string; colors?: string[] }

/** Naikkan bila sumber atau bentuk data kartu berubah. */
export const IMPORT_VERSION = '3';
export const USER_AGENT = 'tcg-stream-kit/0.1';
const HEADERS = { 'User-Agent': USER_AGENT, Accept: 'application/json;q=0.9,*/*;q=0.8' };
/** Server hanya mengunduh gambar dari host resmi masing-masing dataset. */
const IMAGE_HOSTS = [/^cmsassets\.rgpub\.io$/, /^legendstory-production-s3-public\.s3\.amazonaws\.com$/, /^[\w-]+\.scryfall\.io$/, /^static\.wikia\.nocookie\.net$/, /^storage\.googleapis\.com$/];
const TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const MAX_IMAGE = 15 * 1024 * 1024;

const key = (id: string) => createHash('sha1').update(id).digest('hex').slice(0, 20);
/** Keyboard iPhone mengetik apostrof melengkung, sedangkan nama kartu memakai yang lurus. */
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2018\u2019]/g, "'").toLowerCase();

interface Upload { id: string; game: GameId; name: string; kind: CardKind; file: string; version: number }

export class Cards {
  private catalogs = new Map<GameId, CatalogCard[]>();
  private uploads: Upload[];
  private remote = new Map<string, CatalogCard>();
  private pending = new Map<string, Promise<string | null>>();
  private uploadQueue: Promise<unknown> = Promise.resolve();
  private scryfallDown = 0;
  private scryfallQueue: Promise<unknown> = Promise.resolve();
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
    rmSync(join(dir, 'tmp'), { recursive: true, force: true }); // sisa upload yang terputus
    for (const d of ['cards', 'cache', 'uploads', 'legends', 'backs', 'icons', 'tmp']) mkdirSync(join(dir, d), { recursive: true });
    for (const game of ['riftbound', 'fab', 'duel-masters'] as const) this.catalogs.set(game, readJson(join(dir, 'cards', `${game}.json`), []));
    this.uploads = readJson(join(dir, 'uploads', 'index.json'), []);
    for (const c of readJson<CatalogCard[]>(join(dir, 'cache', 'mtg.json'), [])) this.remote.set(c.id, c);
  }

  private toRef(game: GameId, c: CatalogCard): CardRef & { detail: string } {
    const up = this.uploads.find((u) => u.id === c.id && u.game === game);
    const image = up ? `/img/uploads/${up.file}?v=${up.version}` : c.source ? `/img/card/${game}/${encodeURIComponent(c.id)}` : null;
    // Upload untuk legend menggantikan cutout bawaan.
    const cut = join('legends', `${key(c.id)}.webp`);
    const cutout = c.kind !== 'character' || game !== 'riftbound' ? null : up ? image : existsSync(join(this.dir, cut)) ? `/img/${cut.replaceAll('\\', '/')}` : null;
    return { id: c.id, name: c.name, image, cutout, credit: c.credit, detail: c.detail };
  }

  async search(game: GameId, query: string, kind: CardKind | null, colors: string[] = [], gone: () => boolean = () => false) {
    const q = fold(query.trim());
    // Partner Duel Party bisa kreatur apa saja, dan nama Jepangnya ada di detail.
    const dm = game === 'duel-masters';
    if (dm) kind = null;
    // Upload toko tidak punya data warna, jadi hanya muncul tanpa filter.
    const custom = (colors.length ? [] : this.uploads)
      .filter((u) => u.game === game && u.id.startsWith('upload-') && u.kind !== 'back' && (!kind || u.kind === kind) && fold(u.name).includes(q))
      .map((u) => this.toRef(game, { id: u.id, name: u.name, kind: u.kind, detail: 'Upload toko', source: null }));
    if (game === 'mtg') return [...custom, ...(q.length < 2 && !colors.length ? [] : await this.scryfall([query.trim(), kind === 'character' && '(is:commander or t:planeswalker)', colors.length && (colors[0] === 'c' ? 'c:c' : `c>=${colors.join('')}`)].filter(Boolean).join(' '), fold(query.trim()), colors, gone)).map((c) => this.toRef(game, c))];
    const words = q.split(/\s+/).filter(Boolean);
    const hits = (this.catalogs.get(game) ?? []).filter((c) => (!kind || c.kind === kind) && colors.every((id) => c.colors?.includes(id)) && words.every((w) => fold(dm ? `${c.name} ${c.detail}` : c.name).includes(w)));
    hits.sort((a, b) => Number(fold(b.name).startsWith(q)) - Number(fold(a.name).startsWith(q)) || a.name.localeCompare(b.name));
    return [...custom, ...hits.slice(0, kind && kind !== 'card' ? 200 : 60).map((c) => this.toRef(game, c))];
  }

  /** Scryfall membatasi pencarian 2 request/detik, jadi request diantrikan. */
  private scryfall(search: string, query: string, colors: string[], gone: () => boolean): Promise<CatalogCard[]> {
    const local = () => [...this.remote.values()].filter((c) => fold(c.name).includes(fold(query)) && colors.every((id) => c.colors?.includes(id))).slice(0, 60);
    let asked = false;
    const run = async () => {
      // Pencarian yang sudah ditinggalkan browser tidak boleh menahan pencarian berikutnya.
      if (gone()) return [];
      if (Date.now() < this.scryfallDown) return local();
      asked = true;
      try {
        const url = `https://api.scryfall.com/cards/search?unique=cards&order=${query ? 'name' : 'edhrec'}&q=${encodeURIComponent(search)}`;
        const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(5000) }).catch((err) => { this.scryfallDown = Date.now() + 30_000; throw err; });
        if (res.status === 404) return [];
        if (!res.ok) throw new Error(`Scryfall ${res.status}`);
        const { data } = (await res.json()) as { data: any[] };
        const found = data.flatMap((c): CatalogCard[] => {
          const face = c.image_uris ? c : c.card_faces?.[0];
          const source = face?.image_uris?.large;
          const own: string[] = [...new Set<string>([c, ...(c.card_faces ?? [])].flatMap((f) => f.colors ?? []))].map((x) => x.toLowerCase());
          return source ? [{ id: c.id, name: c.name, kind: 'card', detail: c.type_line ?? '', source, credit: c.artist, colors: own.length ? own : ['c'] }] : [];
        });
        const rank = (c: CatalogCard) => (fold(c.name) === fold(query) ? 0 : fold(c.name).startsWith(fold(query)) ? 1 : 2);
        if (query) found.sort((a, b) => rank(a) - rank(b));
        for (const c of found) this.remote.set(c.id, c);
        return found.slice(0, 60);
      } catch (err) {
        console.warn('Scryfall tidak terjangkau, memakai cache lokal:', (err as Error).message);
        return local();
      }
    };
    const result = this.scryfallQueue.then(run);
    this.scryfallQueue = result.then(() => (asked ? new Promise((r) => setTimeout(r, 550)) : undefined));
    return result;
  }

  private find(game: GameId, id: string) {
    return game === 'mtg' ? this.remote.get(id) : this.catalogs.get(game)?.find((c) => c.id === id);
  }

  private cached(name: string) {
    return Object.values(TYPES).map((ext) => `${name}.${ext}`).find((f) => existsSync(join(this.dir, 'cache', f))) ?? null;
  }

  /**
   * Thumbnail tidak boleh menunggu unduhan: browser hanya punya 6 koneksi ke server ini,
   * dan CDN yang lambat akan ikut menahan pencarian. Yang belum tersimpan diarahkan ke CDN.
   */
  thumbnail(game: GameId, id: string): { file: string } | { url: string } | null {
    const file = this.cached(`${game}-${key(id)}-s`);
    if (file) return { file };
    const source = this.find(game, id)?.source;
    if (!source || !URL.canParse(source)) return null;
    void this.image(game, id, true);
    return { url: smallSource(source) };
  }

  /** Path file gambar di cache; diunduh sekali saat pertama diminta. */
  image(game: GameId, id: string, small = false): Promise<string | null> {
    const name = `${game}-${key(id)}${small ? '-s' : ''}`;
    const ready = this.cached(name);
    if (ready) return Promise.resolve(ready);
    const card = this.find(game, id);
    if (!card?.source) return Promise.resolve(null);
    const running = this.pending.get(name);
    if (running) return running;
    const job = this.download(small ? smallSource(card.source) : card.source, name)
      .then((file) => { if (game === 'mtg') this.saveRemote(); return file; })
      .catch((err) => { console.warn(`Gambar ${card.name} gagal diunduh:`, err.message); return null; })
      .finally(() => this.pending.delete(name));
    this.pending.set(name, job);
    return job;
  }

  private remoteTimer: ReturnType<typeof setTimeout> | undefined;
  /** Satu galeri memuat puluhan gambar sekaligus, jadi daftarnya cukup ditulis sekali di akhir. */
  private saveRemote() {
    this.remoteTimer ??= setTimeout(async () => {
      this.remoteTimer = undefined;
      const staged = join(this.dir, 'tmp', `mtg-${randomUUID()}.json`);
      try {
        await writeFile(staged, JSON.stringify([...this.remote.values()].slice(-3000)));
        await moveFile(staged, join(this.dir, 'cache', 'mtg.json'));
      } catch (err) { console.warn('Daftar kartu MTG gagal disimpan:', (err as Error).message); }
    }, 1000).unref();
  }

  private async download(source: string, name: string) {
    const url = new URL(source);
    if (url.protocol !== 'https:' || !IMAGE_HOSTS.some((h) => h.test(url.hostname))) throw new Error(`host ditolak: ${url.hostname}`);
    if (url.hostname === 'cmsassets.rgpub.io') { if (!url.searchParams.has('w')) url.searchParams.set('w', '744'); url.searchParams.set('fm', 'webp'); }
    if (url.hostname === 'static.wikia.nocookie.net' && !url.pathname.includes('/revision/')) url.pathname += '/revision/latest/scale-to-width-down/744';
    const res = await fetch(url, { headers: HEADERS, redirect: 'error', signal: AbortSignal.timeout(20000) });
    const bytes = Buffer.from(await res.arrayBuffer());
    const ext = sniff(bytes);
    if (!res.ok || !ext || !isWhole(bytes) || bytes.length > MAX_IMAGE) throw new Error(`respons tidak valid (${res.status})`);
    const file = join(this.dir, 'cache', `${name}.${ext}`);
    await writeFile(`${file}.tmp`, bytes);
    await moveFile(`${file}.tmp`, file);
    return `${name}.${ext}`;
  }

  /** Berubah setiap ada upload, supaya semua layar memuat ulang galeri dan belakang kartu. */
  get library() { return this.uploads.reduce((max, u) => Math.max(max, u.version), 0); }

  /**
   * Upload dari beberapa perangkat diproses satu per satu. File masuk ke folder sementara dengan
   * nama acak, diperiksa, lalu dipindahkan sekaligus, sehingga tidak ada file setengah jadi atau bentrok.
   */
  private inQueue<T>(job: () => Promise<T>): Promise<T> {
    const result = this.uploadQueue.then(job);
    this.uploadQueue = result.catch(() => {});
    return result;
  }

  private async place(bytes: Buffer, prefix: string) {
    const ext = sniff(bytes);
    if (!ext) throw new Error('File harus berupa PNG, JPG, atau WebP.');
    if (!isWhole(bytes)) throw new Error('File gambar tidak utuh. Coba simpan ulang lalu upload lagi.');
    const file = `${prefix}-${randomUUID()}.${ext}`;
    const staged = join(this.dir, 'tmp', file);
    await writeFile(staged, bytes);
    await moveFile(staged, join(this.dir, 'uploads', file));
    return file;
  }

  /** `replaces` = ID kartu katalog yang gambarnya diganti; tanpa itu dibuat kartu baru. */
  addUpload(game: GameId, kind: CardKind, name: string, bytes: Buffer, replaces?: string) {
    return this.inQueue(async () => {
      const base = replaces ? this.catalogs.get(game)?.find((c) => c.id === replaces) : undefined;
      const target = base ?? (replaces ? this.uploads.find((u) => u.id === replaces && u.game === game) : undefined);
      if (replaces && !target) throw new Error('Kartu yang mau diganti tidak ditemukan.');
      const file = await this.place(bytes, kind === 'back' ? 'back' : 'card');
      const id = kind === 'back' ? `upload-back-${game}` : replaces ?? `upload-${randomUUID()}`;
      const entry: Upload = { id, game, name: target?.name ?? name, kind: target?.kind ?? kind, file, version: Math.max(Date.now(), this.library + 1) };
      const next = [...this.uploads.filter((u) => !(u.id === id && u.game === game)), entry];
      const staged = join(this.dir, 'tmp', `index-${randomUUID()}.json`);
      await writeFile(staged, JSON.stringify(next, null, 2));
      await moveFile(staged, join(this.dir, 'uploads', 'index.json'));
      this.uploads = next;
      return this.toRef(game, base ?? { id, name: entry.name, kind: entry.kind, detail: 'Upload toko', source: null });
    });
  }

  addLogo(bytes: Buffer) {
    return this.inQueue(async () => `/img/uploads/${await this.place(bytes, 'logo')}`);
  }

  /** Gambar belakang kartu: upload toko lebih dulu, lalu hasil impor. */
  back(game: GameId): { dir: string; file: string } | null {
    const id = `upload-back-${game}`;
    const up = this.uploads.find((u) => u.id === id);
    if (up) return { dir: join(this.dir, 'uploads'), file: up.file };
    const file = Object.values(TYPES).map((ext) => `${game}.${ext}`).find((f) => existsSync(join(this.dir, 'backs', f)));
    return file ? { dir: join(this.dir, 'backs'), file } : null;
  }

  /** Logo warna hasil impor. */
  icon(game: GameId, id: string): { dir: string; file: string } | null {
    const file = ['svg', ...Object.values(TYPES)].map((ext) => `${game}-${id}.${ext}`).find((f) => existsSync(join(this.dir, 'icons', f)));
    return file ? { dir: join(this.dir, 'icons'), file } : null;
  }

  counts() { return Object.fromEntries([...this.catalogs].map(([g, c]) => [g, c.length])); }
}

/** Versi kecil dari CDN asal, supaya galeri ringan di laptop dan HP lama. */
function smallSource(source: string) {
  const url = new URL(source);
  if (url.hostname === 'cmsassets.rgpub.io') { url.searchParams.set('w', '240'); url.searchParams.set('fm', 'webp'); }
  else if (url.hostname === 'static.wikia.nocookie.net') url.pathname += '/revision/latest/scale-to-width-down/240';
  else url.pathname = url.pathname.replace('/large/', '/small/');
  return url.href;
}

export const cutoutName = (id: string) => `${key(id)}.webp`;

/** Jenis file ditentukan dari isinya, bukan dari nama atau header. SVG sengaja ditolak. */
export function sniff(b: Buffer): string | null {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/** Upload atau unduhan yang terpotong tetap punya awalan yang benar, jadi akhirnya ikut diperiksa. */
export function isWhole(b: Buffer): boolean {
  const type = sniff(b);
  if (type === 'png') return b.lastIndexOf('IEND') > 0;
  if (type === 'jpg') return b.lastIndexOf(Buffer.from([0xff, 0xd9])) > Math.max(2, b.length - 65_536);
  return type === 'webp' && b.readUInt32LE(4) + 8 <= b.length;
}
