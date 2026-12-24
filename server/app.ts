import { COLORS, parseColors } from '../shared/colors.ts';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { networkInterfaces } from 'node:os';
import { timingSafeEqual, createHash } from 'node:crypto';
import Fastify, { type FastifyRequest } from 'fastify';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import multipart from '@fastify/multipart';
import type { WebSocket } from 'ws';
import { MAX_LOGOS, isGame, type ClientMessage, type ServerMessage } from '../shared/game.ts';
import { Store } from './store.ts';
import { Cards, type CardKind } from './cards.ts';

const HEARTBEAT_MS = 4000;
const MAX_FAILS = 8;
const LOCK_MS = 60_000;

export function lanAddresses(): string[] {
  return Object.values(networkInterfaces()).flat().flatMap((i) => (i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.') ? [i.address] : []));
}

const digest = (s: string) => createHash('sha256').update(s).digest();

export async function createApp(opts: { dataDir: string; pin: string; port: number; distDir?: string }) {
  const app = Fastify({ bodyLimit: 1024 * 1024, routerOptions: { maxParamLength: 500 } }); // ID kartu bisa panjang
  const store = new Store(opts.dataDir);
  const cards = new Cards(opts.dataDir);
  const clients = new Set<WebSocket>();
  // Halaman yang masih terbuka dari versi lama memuat ulang dirinya bila nilai ini berubah.
  const page = opts.distDir && join(opts.distDir, 'index.html');
  const build = page && existsSync(page) ? createHash('sha1').update(readFileSync(page)).digest('hex').slice(0, 12) : '';

  // Batasi tebakan PIN per alamat IP.
  const fails = new Map<string, { count: number; until: number }>();
  const checkPin = (ip: string, pin: unknown): 'ok' | 'salah' | 'terkunci' => {
    const f = fails.get(ip);
    if (f && f.count >= MAX_FAILS) {
      if (Date.now() < f.until) return 'terkunci';
      fails.delete(ip);
    }
    if (typeof pin === 'string' && timingSafeEqual(digest(pin), digest(opts.pin))) { fails.delete(ip); return 'ok'; }
    fails.set(ip, { count: (fails.get(ip)?.count ?? 0) + 1, until: Date.now() + LOCK_MS });
    return 'salah';
  };

  /** Situs lain yang dibuka di HP yang sama tidak boleh mengirim perintah ke server ini. */
  const sameOrigin = (req: FastifyRequest) => {
    const { origin, host } = req.headers;
    if (!origin) return true;
    try {
      const o = new URL(origin);
      return o.host === host || (o.hostname === new URL(`http://${host}`).hostname && o.port === '5173');
    } catch { return false; }
  };

  const send = (ws: WebSocket, msg: ServerMessage) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg)); };
  const stateMessage = (): ServerMessage => ({ type: 'state', state: store.state, canUndo: store.canUndo, library: cards.library, build });
  const broadcast = () => { const m = stateMessage(); for (const ws of clients) send(ws, m); };
  store.onChange(broadcast);

  const alive = new WeakSet<WebSocket>();
  const heartbeat = setInterval(() => {
    for (const ws of clients) {
      if (!alive.has(ws)) { ws.terminate(); continue; }
      alive.delete(ws);
      ws.ping();
      send(ws, { type: 'heartbeat' });
    }
  }, HEARTBEAT_MS);
  app.addHook('onClose', async () => { clearInterval(heartbeat); for (const ws of clients) ws.terminate(); await store.flush(); });

  await app.register(websocket, { options: { maxPayload: 16 * 1024 } });
  await app.register(multipart, { limits: { fileSize: 12 * 1024 * 1024, files: 1, fields: 8 } });

  app.addHook('onRequest', async (req, reply) => {
    if (!sameOrigin(req)) return reply.code(403).send({ error: 'Origin ditolak.' });
  });

  app.get('/ws', { websocket: true }, (ws, req) => {
    let operator = false;
    clients.add(ws);
    alive.add(ws);
    ws.on('pong', () => alive.add(ws));
    ws.on('close', () => clients.delete(ws));
    ws.on('error', () => clients.delete(ws));
    ws.on('message', (raw) => {
      let msg: ClientMessage;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'auth') {
        const result = checkPin(req.ip, msg.pin);
        operator = result === 'ok';
        return send(ws, { type: 'auth', ok: operator, message: operator ? undefined : result === 'salah' ? 'PIN salah.' : 'Terlalu banyak percobaan. Coba lagi dalam 1 menit.' });
      }
      if (msg.type === 'action' && msg.action && typeof msg.action === 'object') {
        // Tanpa PIN, hanya tambah/kurang skor yang diizinkan.
        if (msg.action.type !== 'score' && !operator) return send(ws, { type: 'error', message: 'Butuh PIN operator.' });
        return store.dispatch(msg.action, !operator);
      }
      if (msg.type === 'undo') return operator ? store.undo() : send(ws, { type: 'error', message: 'Butuh PIN operator.' });
    });
    send(ws, stateMessage());
  });

  app.get('/api/info', async () => ({ addresses: lanAddresses(), port: opts.port, cards: cards.counts() }));

  app.get<{ Params: { game: string }; Querystring: { q?: string; kind?: string; colors?: string } }>('/api/cards/:game', async (req, reply) => {
    const { game } = req.params;
    if (!isGame(game)) return reply.code(404).send({ error: 'Game tidak dikenal.' });
    const kind = (['character', 'battlefield', 'card'] as const).find((k) => k === req.query.kind) ?? null;
    return cards.search(game, String(req.query.q ?? '').slice(0, 100), kind, parseColors(game, req.query.colors), () => reply.raw.destroyed);
  });

  app.post('/api/upload', async (req, reply) => {
    const check = checkPin(req.ip, req.headers['x-pin']);
    if (check !== 'ok') return reply.code(check === 'salah' ? 401 : 429).send({ error: 'PIN operator tidak valid.' });
    const file = await req.file();
    if (!file) return reply.code(400).send({ error: 'File belum dipilih.' });
    const bytes = await file.toBuffer(); // biasanya melempar 413 bila melewati batas
    if (file.file.truncated) return reply.code(413).send({ error: 'File terlalu besar.' });
    const field = (n: string) => { const f = file.fields[n]; return f && !Array.isArray(f) && f.type === 'field' ? String(f.value) : ''; };
    try {
      if (field('kind') === 'logo') {
        // Logo langsung dipasang di sini, jadi tidak bergantung pada pesan kedua dari browser.
        const full = () => new Error(`Maksimal ${MAX_LOGOS} logo. Hapus salah satu dulu.`);
        if (store.state.logos.length >= MAX_LOGOS) throw full();
        const url = await cards.addLogo(bytes);
        store.dispatch({ type: 'addLogo', url });
        // Upload lain bisa mengisi tempat terakhir selagi file ini disimpan.
        if (!store.state.logos.includes(url)) throw full();
        return { url };
      }
      const game = field('game');
      const kind = field('kind');
      const name = field('name').trim().slice(0, 120);
      if (!isGame(game) || !['character', 'battlefield', 'card', 'back'].includes(kind)) throw new Error('Tujuan upload tidak valid.');
      if (!name) throw new Error('Nama kartu wajib diisi.');
      const card = await cards.addUpload(game, kind as CardKind, name, bytes, field('replaces') || undefined);
      store.dispatch({ type: 'refreshCard', game, card });
      broadcast();
      return card;
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  await app.register(fastifyStatic, { root: join(opts.dataDir, 'uploads'), prefix: '/img/uploads/', allowedPath: (p) => !p.endsWith('.json') });
  await app.register(fastifyStatic, { root: join(opts.dataDir, 'legends'), prefix: '/img/legends/', decorateReply: false });
  app.get<{ Params: { game: string; id: string } }>('/img/icon/:game/:id', async (req, reply) => {
    const { game, id } = req.params;
    const icon = isGame(game) && COLORS[game].some((c) => c.id === id) ? cards.icon(game, id) : null;
    if (!icon) return reply.code(404).send({ error: 'Logo belum ada.' });
    return reply.header('Cache-Control', 'no-cache').sendFile(icon.file, icon.dir);
  });
  app.get<{ Params: { game: string } }>('/img/back/:game', async (req, reply) => {
    const back = isGame(req.params.game) ? cards.back(req.params.game) : null;
    if (!back) return reply.code(404).send({ error: 'Gambar belakang kartu belum ada.' });
    return reply.header('Cache-Control', 'no-cache').sendFile(back.file, back.dir);
  });
  app.get<{ Params: { game: string; id: string }; Querystring: { s?: string } }>('/img/card/:game/:id', async (req, reply) => {
    const { game, id } = req.params;
    const thumb = isGame(game) && req.query.s === '1' ? cards.thumbnail(game, id) : null;
    if (thumb && 'url' in thumb) return reply.header('Cache-Control', 'no-store').redirect(thumb.url);
    const file = thumb?.file ?? (isGame(game) ? await cards.image(game, id) : null);
    if (!file) return reply.code(404).send({ error: 'Gambar tidak tersedia.' });
    return reply.header('Cache-Control', 'public, max-age=604800').sendFile(file, join(opts.dataDir, 'cache'));
  });

  if (opts.distDir && existsSync(opts.distDir)) {
    await app.register(fastifyStatic, { root: opts.distDir, prefix: '/', decorateReply: false, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.method !== 'GET' || /^\/(api|img|ws|assets)\b/.test(req.url)) return reply.code(404).send({ error: 'Tidak ditemukan.' });
      return reply.header('Cache-Control', 'no-cache').sendFile('index.html', opts.distDir!);
    });
  }
  return { app, store };
}
