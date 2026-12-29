import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { open, readdir, rm, writeFile } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { join } from 'node:path';
import type { CardRef, GameId, Motion as MotionRef } from '../shared/game.ts';
import { DECK_IS_CARD } from '../shared/metagame.ts';
import { moveFile, readJson } from './files.ts';

export type CardKind = 'character' | 'battlefield' | 'card' | 'back';
export interface CatalogCard { id: string; name: string; kind: CardKind; detail: string; source: string | null; credit?: string; colors?: string[]; life?: number }

/** Raise this when the card sources or data shape change: every game is imported again. A new game does not need it. */
export const IMPORT_VERSION = '4';
/** Games whose card list is imported. MTG is searched online instead. */
export const CATALOGS = ['riftbound', 'fab', 'duel-masters', 'pokemon', 'one-piece', 'gundam', 'hero-rush', 'lorcana', 'yugioh'] as const;
/** Many cards share a name here, so the set, number and other names can be searched too. */
const BY_DETAIL: GameId[] = ['duel-masters', 'pokemon', 'one-piece', 'gundam', 'hero-rush', 'lorcana', 'yugioh'];
export const USER_AGENT = 'tcg-stream-kit/0.1';
const HEADERS = { 'User-Agent': USER_AGENT, Accept: 'application/json;q=0.9,*/*;q=0.8' };
/** The server only downloads images from each dataset's official hosts. */
const IMAGE_HOSTS = [/^cmsassets\.rgpub\.io$/, /^legendstory-production-s3-public\.s3\.amazonaws\.com$/, /^[\w-]+\.scryfall\.io$/, /^static\.wikia\.nocookie\.net$/, /^images\.pokemontcg\.io$/, /^images\.scrydex\.com$/, /^en\.onepiece-cardgame\.com$/, /^optcgapi\.com$/, /^img\.deckodex\.com$/, /^marvel-tcg\.janime\.cn$/, /^cards\.lorcast\.io$/, /^images\.ygoprodeck\.com$/];
/** YGOPRODeck forbids hotlinking and blocks heavy use (20 requests per second): browsers never go there, and downloads start 100 ms apart. */
const OWN_COPY = 'images.ygoprodeck.com';
/** Anybody can own a folder on storage.googleapis.com, so only this one counts. */
const isImageSource = (url: URL) => url.protocol === 'https:' && (IMAGE_HOSTS.some((h) => h.test(url.hostname)) || (url.hostname === 'storage.googleapis.com' && url.pathname.startsWith('/fabmaster/')));
const OWN_COPY_GAP = 100;
/** Waiting downloads of one kind. Above this the oldest is given up: it belongs to a search nobody looks at any more. */
const OWN_COPY_WAITING = 120;
const BY_NAME = new Intl.Collator();
/** Downloads from the other sources at the same time. */
const DOWNLOADS = 6;
const MAX_WAITING = 240;
const MAX_WORDS = 8;
/** Place in the line: 0 = chosen by the operator, 1 = full picture, 2 = gallery picture. */
interface Turn { name: string; rank: 0 | 1 | 2; go: () => void; drop: (e: Error) => void }
const DROPPED = new Error('too many downloads are waiting');
/** Marks the small image in an address of this server. No card ID ends like this. */
/** These sites do not let a browser show their pictures on another page, so the pages always get the copy of this server. */
const NO_HOTLINK = [OWN_COPY, 'en.onepiece-cardgame.com'];
const SMALL = '@small';
const TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/avif': 'avif' };
const MAX_IMAGE = 15 * 1024 * 1024;

const key = (id: string) => createHash('sha1').update(id).digest('hex').slice(0, 20);
/** iPhone keyboards type curly apostrophes, while card names use straight ones. */
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2018\u2019]/g, "'").toLowerCase();

interface Upload { id: string; game: GameId; name: string; kind: CardKind; file: string; version: number }

/** Links a looping video in the store's own video folder to a card, so it is only chosen once. */
interface Motion { game: GameId; id: string; file: string; focus?: number }
/** Official Flesh and Blood videos leave the left side empty for text, so the hero stands on the right. */
const defaultFocus = (game: GameId) => (game === 'fab' ? 71 : 50);

export class Cards {
  private motions: Motion[];
  /** Belongs to the store: no videos ship with the app. */
  readonly videoDir: string;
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
    this.videoDir = join(dir, 'videos');
    rmSync(join(dir, 'tmp'), { recursive: true, force: true }); // leftovers of interrupted uploads
    for (const d of ['cards', 'cache', 'uploads', 'legends', 'backs', 'icons', 'videos', 'tmp']) mkdirSync(join(dir, d), { recursive: true });
    // Sorted once here, because thousands of names are too many to sort for every search.
    for (const game of CATALOGS) this.catalogs.set(game, readJson<CatalogCard[]>(join(dir, 'cards', `${game}.json`), []).sort((a, b) => BY_NAME.compare(a.name, b.name)));
    this.uploads = readJson(join(dir, 'uploads', 'index.json'), []);
    this.motions = readJson(join(this.videoDir, 'heroes.json'), []);
    for (const c of readJson<CatalogCard[]>(join(dir, 'cache', 'mtg.json'), [])) this.remote.set(c.id, c);
  }

  private toRef(game: GameId, c: CatalogCard): CardRef & { detail: string } {
    const up = this.uploads.find((u) => u.id === c.id && u.game === game);
    const image = up ? `/img/uploads/${up.file}?v=${up.version}` : c.source ? `/img/card/${game}/${encodeURIComponent(c.id)}` : null;
    // An upload for a legend replaces the built-in cutout.
    const cut = join('legends', `${key(c.id)}.webp`);
    const cutout = c.kind !== 'character' || game !== 'riftbound' ? null : up ? image : existsSync(join(this.dir, cut)) ? `/img/${cut.replaceAll('\\', '/')}` : null;
    return { id: c.id, name: c.name, image, cutout, credit: c.credit, detail: c.detail, ...(c.life && { life: c.life }) };
  }

  private foldedCards = new WeakMap<CatalogCard, [name: string, all: string]>();
  /** The name, and the name with its details, ready for searching. Thousands of cards are compared for every letter typed. */
  private folded(c: CatalogCard) {
    let f = this.foldedCards.get(c);
    if (!f) this.foldedCards.set(c, f = [fold(c.name), fold(`${c.name} ${c.detail}`)]);
    return f;
  }

  async search(game: GameId, query: string, kind: CardKind | null, colors: string[] = [], gone: () => boolean = () => false) {
    const q = fold(query.trim());
    // A Duel Party partner can be any creature.
    if (game === 'duel-masters') kind = null;
    const detail = BY_DETAIL.includes(game);
    // Store uploads have no colour data, so they only appear without a filter.
    const custom = (colors.length ? [] : this.uploads)
      .filter((u) => u.game === game && u.id.startsWith('upload-') && u.kind !== 'back' && (!kind || u.kind === kind) && fold(u.name).includes(q))
      .map((u) => this.toRef(game, { id: u.id, name: u.name, kind: u.kind, detail: 'Store upload', source: null }));
    if (game === 'mtg') return [...custom, ...(q.length < 2 && !colors.length ? [] : await this.scryfall([query.trim(), kind === 'character' && '(is:commander or t:planeswalker)', colors.length && (colors[0] === 'c' ? 'c:c' : `c>=${colors.join('')}`)].filter(Boolean).join(' '), fold(query.trim()), colors, gone)).map((c) => this.toRef(game, c))];
    const words = [...new Set(q.split(/\s+/).filter(Boolean))].slice(0, MAX_WORDS);
    const hits = (this.catalogs.get(game) ?? []).filter((c) => (!kind || c.kind === kind) && colors.every((id) => c.colors?.includes(id)) && (!words.length || words.every((w) => this.folded(c)[detail ? 1 : 0].includes(w))));
    if (q) hits.sort((a, b) => Number(this.folded(b)[0].startsWith(q)) - Number(this.folded(a)[0].startsWith(q)));
    return [...custom, ...hits.slice(0, kind && kind !== 'card' ? 200 : 60).map((c) => this.toRef(game, c))];
  }

  /**
   * The hero, legend or Leader that each deck name stands for, or null. Several cards can share a name
   * (One Piece has many Leaders called Luffy), and a wrong picture is worse than none, so only a single match counts.
   */
  decks(game: GameId, names: string[]): Record<string, { name: string; image: string } | null> {
    const own = this.uploads.filter((u) => u.game === game && u.id.startsWith('upload-') && u.kind === 'character').map((u): CatalogCard => ({ id: u.id, name: u.name, kind: u.kind, detail: '', source: null }));
    const all = DECK_IS_CARD.includes(game) ? [...own, ...(this.catalogs.get(game) ?? []).filter((c) => c.kind === 'character')] : [];
    const plain = (s: string) => fold(s).replace(/[^\p{L}\p{N}]/gu, '');
    const index = (of: (c: CatalogCard) => string) => { const m = new Map<string, CatalogCard[]>(); for (const c of all) m.set(of(c), [...(m.get(of(c)) ?? []), c]); return m; };
    const [exact, loose, short, numbers] = [index((c) => c.name), index((c) => plain(c.name)), index((c) => plain(c.name.split(/, | - /)[0])), index((c) => c.id.toUpperCase())];
    return Object.fromEntries(names.map((name) => {
      // "OP05-060 Luffy" says exactly which Leader it is.
      const number = /\b[A-Z]{1,4}\d{0,3}-\d{3}\b/i.exec(name)?.[0].toUpperCase();
      const found = (number && numbers.get(number)) || exact.get(name.trim()) || (plain(name) && (loose.get(plain(name)) ?? short.get(plain(name)))) || [];
      const image = found.length === 1 ? this.toRef(game, found[0]).image : null;
      return [name, image ? { name: found[0].name, image } : null];
    }));
  }

  /** Scryfall limits searches to 2 requests per second, so requests are queued. */
  private scryfall(search: string, query: string, colors: string[], gone: () => boolean): Promise<CatalogCard[]> {
    const local = () => [...this.remote.values()].filter((c) => fold(c.name).includes(fold(query)) && colors.every((id) => c.colors?.includes(id))).slice(0, 60);
    let asked = false;
    const run = async () => {
      // A search the browser has abandoned must not hold up the next one.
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
        console.warn('Scryfall is unreachable, using the local cache:', (err as Error).message);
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

  /** Sources without a small version share one file, so nothing is downloaded or stored twice. */
  private fileName(game: GameId, id: string, source: string | null | undefined, small: boolean) {
    return `${game}-${key(id)}${small && !(source && URL.canParse(source) && smallSource(source) === source) ? '-s' : ''}`;
  }

  private cached(name: string) {
    return Object.values(TYPES).map((ext) => `${name}.${ext}`).find((f) => existsSync(join(this.dir, 'cache', f))) ?? null;
  }

  /**
   * Thumbnails must not wait for downloads: the browser only has 6 connections to this server,
   * and a slow CDN would hold up searches too. Images not stored yet redirect to the CDN,
   * or to this server's own copy where the source forbids that.
   */
  thumbnail(game: GameId, id: string): { file: string } | { url: string } | null {
    const source = this.find(game, id)?.source;
    const file = this.cached(this.fileName(game, id, source, true));
    if (file) return { file };
    // A list from outside must not send the browser to any address it likes.
    if (!source || !URL.canParse(source) || !isImageSource(new URL(source))) return null;
    void this.image(game, id, true);
    if (NO_HOTLINK.includes(new URL(source).hostname)) return { url: `/img/card/${game}/${encodeURIComponent(id + SMALL)}` };
    return { url: smallSource(source) };
  }

  /** Path of the cached image file; downloaded once, on first request. */
  image(game: GameId, id: string, small = false): Promise<string | null> {
    if (id.endsWith(SMALL)) return this.image(game, id.slice(0, -SMALL.length), true);
    const card = this.find(game, id);
    const name = this.fileName(game, id, card?.source, small);
    const ready = this.cached(name);
    if (ready) return Promise.resolve(ready);
    if (!card?.source) return Promise.resolve(null);
    const running = this.pending.get(name);
    if (running) return running;
    const job = this.download(small ? smallSource(card.source) : card.source, name, small ? 2 : 1)
      .then((file) => { if (game === 'mtg') this.saveRemote(); return file; })
      .catch((err) => { if (err !== DROPPED) console.warn(`Could not download the image of ${card.name}:`, err.message); return null; })
      .finally(() => this.pending.delete(name));
    this.pending.set(name, job);
    return job;
  }

  private remoteTimer: ReturnType<typeof setTimeout> | undefined;
  /** One gallery loads dozens of images at once, so the list is written once at the end. */
  private saveRemote() {
    this.remoteTimer ??= setTimeout(async () => {
      this.remoteTimer = undefined;
      const staged = join(this.dir, 'tmp', `mtg-${randomUUID()}.json`);
      try {
        await writeFile(staged, JSON.stringify([...this.remote.values()].slice(-3000)));
        await moveFile(staged, join(this.dir, 'cache', 'mtg.json'));
      } catch (err) { console.warn('Could not save the MTG card list:', (err as Error).message); }
    }, 1000).unref();
  }

  private turns: Turn[] = [];
  private turnTimer: ReturnType<typeof setTimeout> | undefined;
  private ownCopyNext = 0;
  private ownCopyDown = 0;
  /** After a failure the gallery stops asking for a while. A full picture is one deliberate click, so it may still try. */
  private checkSource(small: boolean) {
    if (small && Date.now() < this.ownCopyDown) throw new Error('waiting before asking the source again');
  }

  private ownCopyTurn(name: string, rank: 1 | 2) {
    return new Promise<void>((go, drop) => {
      this.join(this.turns, { name, rank, go, drop }, OWN_COPY_WAITING);
      this.nextTurn();
    });
  }
  private join(line: Turn[], turn: Turn, max: number) {
    line.push(turn);
    const same = line.filter((t) => t.rank === turn.rank);
    if (same.length > max) { line.splice(line.indexOf(same[0]), 1); same[0].drop(DROPPED); }
  }
  private first(line: Turn[]) { return line.splice(line.indexOf(line.reduce((a, b) => (b.rank < a.rank ? b : a))), 1)[0]; }

  private slots: Turn[] = [];
  private running = 0;
  private slot(name: string, rank: 1 | 2) {
    return new Promise<void>((go, drop) => { this.join(this.slots, { name, rank, go, drop }, MAX_WAITING); this.nextSlot(); });
  }
  private nextSlot() {
    while (this.running < DOWNLOADS && this.slots.length) { this.running++; this.first(this.slots).go(); }
  }

  private nextTurn() {
    if (this.turnTimer || !this.turns.length) return;
    this.turnTimer = setTimeout(() => {
      this.turnTimer = undefined;
      this.ownCopyNext = Date.now() + OWN_COPY_GAP;
      this.first(this.turns).go();
      this.nextTurn();
    }, Math.max(0, this.ownCopyNext - Date.now()));
  }

  /** Gives up every waiting download. */
  stop() {
    clearTimeout(this.turnTimer);
    this.turnTimer = undefined;
    for (const t of [...this.turns.splice(0), ...this.slots.splice(0)]) t.drop(DROPPED);
  }

  /** Moves the full picture of a card to the front of the line. */
  want(game: GameId, id: string) {
    const card = this.find(game, id);
    if (!card?.source) return;
    void this.image(game, id);
    const turn = [...this.turns, ...this.slots].find((t) => t.name === this.fileName(game, id, card.source, false));
    if (turn) turn.rank = 0;
  }

  private async download(source: string, name: string, rank: 1 | 2) {
    if (URL.canParse(source) && new URL(source).hostname === OWN_COPY) return this.fetchImage(source, name);
    await this.slot(name, rank);
    try { return await this.fetchImage(source, name); } finally { this.running--; this.nextSlot(); }
  }

  private async fetchImage(source: string, name: string) {
    const url = new URL(source);
    if (!isImageSource(url)) throw new Error(`host not allowed: ${url.hostname}`);
    if (url.hostname === 'cmsassets.rgpub.io') { if (!url.searchParams.has('w')) url.searchParams.set('w', '744'); url.searchParams.set('fm', 'webp'); }
    if (url.hostname === 'static.wikia.nocookie.net' && !url.pathname.includes('/revision/')) url.pathname += '/revision/latest/scale-to-width-down/744';
    const own = url.hostname === OWN_COPY;
    const small = own && url.pathname.includes('/cards_small/');
    if (own) { this.checkSource(small); await this.ownCopyTurn(name, small ? 2 : 1); this.checkSource(small); }
    // The browser waits for these small images, so a source that hangs is given up sooner.
    const res = await fetch(url, { headers: HEADERS, redirect: 'error', signal: AbortSignal.timeout(small ? 5000 : 20000) }).catch((err) => { if (own) this.ownCopyDown = Date.now() + 30_000; throw err; });
    if (own && (res.status === 403 || res.status === 429 || res.status >= 500)) this.ownCopyDown = Date.now() + 30_000;
    const bytes = Buffer.from(await res.arrayBuffer());
    const ext = sniff(bytes);
    if (!res.ok || !ext || !isWhole(bytes) || bytes.length > MAX_IMAGE) throw new Error(`invalid response (${res.status})`);
    const file = join(this.dir, 'cache', `${name}.${ext}`);
    await writeFile(`${file}.tmp`, bytes);
    await moveFile(`${file}.tmp`, file);
    return `${name}.${ext}`;
  }

  /** Changes on every upload, so all screens reload the gallery and card backs. */
  get library() { return this.uploads.reduce((max, u) => Math.max(max, u.version), 0); }

  /**
   * Uploads from several devices are handled one at a time. Files go into a staging folder under
   * a random name, are checked, then moved in one step, so there are no half-written or clashing files.
   */
  private inQueue<T>(job: () => Promise<T>): Promise<T> {
    const result = this.uploadQueue.then(job);
    this.uploadQueue = result.catch(() => {});
    return result;
  }

  private async place(bytes: Buffer, prefix: string) {
    const ext = sniff(bytes);
    // AVIF is only accepted from card sources: older phones and browsers cannot show it.
    if (!ext || ext === 'avif') throw new Error('The file must be a PNG, JPG or WebP image.');
    if (!isWhole(bytes)) throw new Error('The image file is incomplete. Save it again, then retry the upload.');
    const file = `${prefix}-${randomUUID()}.${ext}`;
    const staged = join(this.dir, 'tmp', file);
    await writeFile(staged, bytes);
    await moveFile(staged, join(this.dir, 'uploads', file));
    return file;
  }

  /** `replaces` = ID of the catalog card whose image is replaced; without it a new card is created. */
  addUpload(game: GameId, kind: CardKind, name: string, bytes: Buffer, replaces?: string) {
    return this.inQueue(async () => {
      const base = replaces ? this.catalogs.get(game)?.find((c) => c.id === replaces) : undefined;
      const target = base ?? (replaces ? this.uploads.find((u) => u.id === replaces && u.game === game) : undefined);
      if (replaces && !target) throw new Error('The card to replace was not found.');
      const file = await this.place(bytes, kind === 'back' ? 'back' : 'card');
      const id = kind === 'back' ? `upload-back-${game}` : replaces ?? `upload-${randomUUID()}`;
      const entry: Upload = { id, game, name: target?.name ?? name, kind: target?.kind ?? kind, file, version: Math.max(Date.now(), this.library + 1) };
      const next = [...this.uploads.filter((u) => !(u.id === id && u.game === game)), entry];
      const staged = join(this.dir, 'tmp', `index-${randomUUID()}.json`);
      await writeFile(staged, JSON.stringify(next, null, 2));
      await moveFile(staged, join(this.dir, 'uploads', 'index.json'));
      this.uploads = next;
      return this.toRef(game, base ?? { id, name: entry.name, kind: entry.kind, detail: 'Store upload', source: null });
    });
  }

  /** Null when there is no video, or when its file was taken out of the folder. */
  motion(game: GameId, id: string | undefined): MotionRef | null {
    const found = this.motions.find((m) => m.game === game && m.id === id);
    const info = found && statSync(join(this.videoDir, found.file), { throwIfNoEntry: false });
    return found && info?.isFile() ? { file: found.file, url: `/img/videos/${encodeURIComponent(found.file)}?v=${Math.round(info.mtimeMs)}`, focus: found.focus ?? defaultFocus(game) } : null;
  }

  /** Every video in the folder: uploads, and files the store copied there itself. */
  async videos() {
    const files = await readdir(this.videoDir, { withFileTypes: true });
    return files.filter((f) => f.isFile() && isVideoName(f.name)).map((f) => f.name).sort((a, b) => a.localeCompare(b));
  }

  /** Videos can be large, so they go straight to disk instead of through memory. */
  async addVideo(name: string, video: Readable & { truncated?: boolean }) {
    const staged = join(this.dir, 'tmp', randomUUID());
    try {
      await pipeline(video, createWriteStream(staged));
      if (video.truncated) throw new Error(`The video is too large (${MAX_VIDEO_MB} MB maximum).`);
      const ext = await videoType(staged);
      if (!ext) throw new Error('The file must be an MP4 or WebM video.');
      // Keep the name readable, without characters Windows refuses.
      const base = name.replace(/\.[^.]*$/, '').normalize('NFC').replace(/[^\p{L}\p{N} ()_-]+/gu, ' ').replace(/ +/g, ' ').trim().slice(0, 80) || 'video';
      return await this.inQueue(async () => {
        const { size } = statSync(staged);
        for (let n = 1; ; n++) {
          const file = `${base}${n > 1 ? ` (${n})` : ''}.${ext}`;
          const there = statSync(join(this.videoDir, file), { throwIfNoEntry: false });
          // The same video uploaded again is not stored twice.
          if (there?.isFile() && there.size === size) return file;
          if (there) continue;
          await moveFile(staged, join(this.videoDir, file));
          return file;
        }
      });
    } finally { await rm(staged, { force: true }); }
  }

  /** Links a video to a card or moves the hero in it. */
  setMotion(game: GameId, id: string, change: { file?: string; focus?: number }) {
    return this.inQueue(async () => {
      if (change.file !== undefined && (!(await this.videos()).includes(change.file) || !(await videoType(join(this.videoDir, change.file))))) throw new Error('This video cannot be used. It must be an MP4 or WebM file in the video folder.');
      const old = this.motions.find((m) => m.game === game && m.id === id);
      const file = change.file ?? old?.file;
      if (file) await this.saveMotions([...this.motions.filter((m) => m !== old), { game, id, file, focus: change.focus ?? (file === old?.file ? old.focus : undefined) }]);
    });
  }

  /** Only unlinks the video; the file stays in the folder for next time. */
  removeMotion(game: GameId, id: string) {
    return this.inQueue(() => this.saveMotions(this.motions.filter((m) => !(m.game === game && m.id === id))));
  }

  private async saveMotions(next: Motion[]) {
    const staged = join(this.dir, 'tmp', `motions-${randomUUID()}.json`);
    await writeFile(staged, JSON.stringify(next, null, 2));
    await moveFile(staged, join(this.videoDir, 'heroes.json'));
    this.motions = next;
  }

  addLogo(bytes: Buffer) {
    return this.inQueue(async () => `/img/uploads/${await this.place(bytes, 'logo')}`);
  }

  addBackground(bytes: Buffer) {
    return this.inQueue(async () => `/img/uploads/${await this.place(bytes, 'background')}`);
  }

  /** Card back image: store upload first, then the imported one. */
  back(game: GameId): { dir: string; file: string } | null {
    const id = `upload-back-${game}`;
    const up = this.uploads.find((u) => u.id === id);
    if (up) return { dir: join(this.dir, 'uploads'), file: up.file };
    const file = Object.values(TYPES).map((ext) => `${game}.${ext}`).find((f) => existsSync(join(this.dir, 'backs', f)));
    return file ? { dir: join(this.dir, 'backs'), file } : null;
  }

  /** Imported colour logo. */
  icon(game: GameId, id: string): { dir: string; file: string } | null {
    const file = ['svg', ...Object.values(TYPES)].map((ext) => `${game}-${id}.${ext}`).find((f) => existsSync(join(this.dir, 'icons', f)));
    return file ? { dir: join(this.dir, 'icons'), file } : null;
  }

  counts() { return Object.fromEntries([...this.catalogs].map(([g, c]) => [g, c.length])); }
}

/** Small version from the original CDN, to keep the gallery light on old laptops and phones. */
function smallSource(source: string) {
  const url = new URL(source);
  if (url.hostname === 'cmsassets.rgpub.io') { url.searchParams.set('w', '240'); url.searchParams.set('fm', 'webp'); }
  else if (url.hostname === 'static.wikia.nocookie.net') url.pathname += '/revision/latest/scale-to-width-down/240';
  else if (url.hostname === 'marvel-tcg.janime.cn') url.search = url.search.replace('/w/960/', '/w/240/');
  else if (url.hostname === OWN_COPY) url.pathname = url.pathname.replace('/cards/', '/cards_small/');
  else url.pathname = url.pathname.replace('/large/', '/small/').replace(/^(\/pokemon\/.+)\/large$/, '$1/small').replace('_hires.png', '.png');
  return url.href;
}

export const cutoutName = (id: string) => `${key(id)}.webp`;

/** The file type comes from its content, not its name or headers. SVG is refused on purpose. */
export function sniff(b: Buffer): string | null {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (b.toString('latin1', 4, 12) === 'ftypavif') return 'avif';
  return null;
}

export const MAX_VIDEO_MB = 200;
export const isVideoName = (name: string) => /^[^.].*\.(mp4|webm)$/i.test(name);
async function videoType(path: string): Promise<'mp4' | 'webm' | null> {
  const file = await open(path);
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(12), 0, 12, 0);
    if (bytesRead < 12) return null;
    if (buffer.readUInt32BE(0) === 0x1a45dfa3) return 'webm';
    return buffer.toString('latin1', 4, 8) === 'ftyp' && buffer.toString('latin1', 8, 12) !== 'qt  ' ? 'mp4' : null;
  } finally { await file.close(); }
}

/** A truncated upload or download still starts correctly, so the end is checked too. */
export function isWhole(b: Buffer): boolean {
  const type = sniff(b);
  if (type === 'png') return b.lastIndexOf('IEND') > 0;
  if (type === 'jpg') return b.lastIndexOf(Buffer.from([0xff, 0xd9])) > Math.max(2, b.length - 65_536);
  if (type === 'avif') return isWholeAvif(b);
  return type === 'webp' && b.readUInt32LE(4) + 8 <= b.length;
}

/** AVIF is a row of boxes that each start with their length: all must fit, and the picture needs its description (meta) and its data (mdat). */
function isWholeAvif(b: Buffer): boolean {
  const found = new Set<string>();
  let at = 0;
  while (at + 8 <= b.length) {
    const long = b.readUInt32BE(at) === 1;
    if (long && at + 16 > b.length) return false;
    const size = long ? Number(b.readBigUInt64BE(at + 8)) : b.readUInt32BE(at);
    // 0 means "until the end of the file", which would hide a cut-off download.
    if (size < (long ? 16 : 8) || at + size > b.length) return false;
    found.add(b.toString('latin1', at + 4, at + 8));
    at += size;
  }
  return at === b.length && found.has('meta') && found.has('mdat');
}
