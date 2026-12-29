import { COLORS, parseColors } from '../shared/colors.ts';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isIP } from 'node:net';
import { hostname, networkInterfaces } from 'node:os';
import { timingSafeEqual, createHash } from 'node:crypto';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import multipart from '@fastify/multipart';
import type { WebSocket } from 'ws';
import { MAX_LOGOS, isGame, type ClientMessage, type ServerMessage } from '../shared/game.ts';
import { Obs, ObsError, type Target } from './obs.ts';
import { SCENES, type SceneId } from '../shared/scenes.ts';
import { Store } from './store.ts';
import { Cards, MAX_VIDEO_MB, isVideoName, type CardKind } from './cards.ts';

const HEARTBEAT_MS = 4000;
const MAX_FAILS = 8;
const LOCK_MS = 60_000;
/** Deck names in one request. A chart holds fewer, but a file can have more before the operator merges them. */
const MAX_NAMES = 200;

export function lanAddresses(): string[] {
  return Object.values(networkInterfaces()).flat().flatMap((i) => (i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.') ? [i.address] : []));
}

/** Everyone on the shop's Wi-Fi can open a connection, so none may cost much. */
const MAX_UNREAD = 1_000_000;
const MAX_SOCKETS = 40;
/** Connections of any kind from one address. A browser uses six, and one more for the score. */
const MAX_CONNECTIONS = 120;
const MAX_SEARCHES = 6;
/** Searches from one address: this many at once, then this many a second. Nobody types faster. */
const SEARCH_BURST = 20;
const SEARCHES_PER_SECOND = 10;
/** Pages hear about changes at most this often, however many people are tapping. */
const SEND_MS = 50;
/** Messages without a PIN: this many at once, then this many a second. Two players on one phone do not tap faster. */
const TAPS = 80;
const TAPS_PER_SECOND = 40;
const isLocal = (ip: string) => /^(::ffff:)?127\.|^::1$/.test(ip);
/** Other names could belong to a website that points its own name at this computer. */
const isOwnName = (name: string) => {
  const own = hostname().split('.')[0].toLowerCase();
  // Routers add an ending of their own. None of these can be bought by a website.
  return name === 'localhost' || isIP(name.replace(/^\[|\]$/g, '')) > 0 || name === own || ['local', 'lan', 'home', 'home.arpa', 'internal', 'localdomain', 'fritz.box'].some((end) => name === `${own}.${end}`);
};

/** Lets `burst` through at once, then `rate` a second. */
const allowance = (burst: number, rate: number) => {
  let [left, at] = [burst, Date.now()];
  return {
    take: () => { const now = Date.now(); left = Math.min(burst, left + ((now - at) / 1000) * rate); at = now; return left >= 1 && left-- > 0; },
    full: () => left + ((Date.now() - at) / 1000) * rate >= burst,
  };
};

const digest = (s: string) => createHash('sha256').update(s).digest();

/** Without `obs` nothing ever connects to OBS, so a test cannot reach the real one by accident. */
export async function createApp(opts: { dataDir: string; pin: string; port: number; distDir?: string; obs?: Target | null; obsRetryMs?: number; obsPageMs?: number }) {
  // A browser keeps spare connections open. Without this the old server would live on after a restart, and answer on them.
  const app = Fastify({ forceCloseConnections: true, bodyLimit: 1024 * 1024, routerOptions: { maxParamLength: 500 } }); // card IDs can be long
  const connections = new Map<string, number>();
  app.server.on('connection', (socket) => {
    const ip = socket.remoteAddress ?? '';
    const count = (connections.get(ip) ?? 0) + 1;
    if (count > MAX_CONNECTIONS && !isLocal(ip)) return socket.destroy();
    connections.set(ip, count);
    socket.on('close', () => { const n = connections.get(ip)! - 1; if (n) connections.set(ip, n); else connections.delete(ip); });
  });
  const store = new Store(opts.dataDir);
  const cards = new Cards(opts.dataDir);
  const clients = new Set<WebSocket>();
  const operators = new Set<WebSocket>();
  // Pages left open from an older version reload themselves when this value changes.
  const page = opts.distDir && join(opts.distDir, 'index.html');
  const build = page && existsSync(page) ? createHash('sha1').update(readFileSync(page)).digest('hex').slice(0, 12) : '';

  // Limit PIN guesses per IP address.
  const fails = new Map<string, { count: number; until: number }>();
  const checkPin = (ip: string, pin: unknown): 'ok' | 'wrong' | 'locked' => {
    const f = fails.get(ip);
    if (f && f.count >= MAX_FAILS) {
      if (Date.now() < f.until) return 'locked';
      fails.delete(ip);
    }
    if (typeof pin === 'string' && timingSafeEqual(digest(pin), digest(opts.pin))) { fails.delete(ip); return 'ok'; }
    fails.set(ip, { count: (fails.get(ip)?.count ?? 0) + 1, until: Date.now() + LOCK_MS });
    return 'wrong';
  };

  /** Other sites open on the same phone must not send commands to this server. */
  const refusal = (req: FastifyRequest) => {
    const { origin, host } = req.headers;
    try {
      const own = new URL(`http://${host}`);
      if (!isOwnName(own.hostname)) return `This name does not belong to the scoreboard. Use the address with numbers, for example http://${lanAddresses()[0] ?? '192.168.1.10'}:${opts.port}. The operator page lists it under Addresses.`;
      if (!origin || new URL(origin).host === own.host) return null;
    } catch { /* not an address */ }
    return 'Origin not allowed.';
  };

  const sendText = (ws: WebSocket, text: string) => {
    // A page that does not read must not fill the memory. It reconnects by itself.
    if (ws.bufferedAmount > MAX_UNREAD) return ws.terminate();
    if (ws.readyState === ws.OPEN) ws.send(text);
  };
  const send = (ws: WebSocket, msg: ServerMessage) => sendText(ws, JSON.stringify(msg));
  const stateMessage = (): ServerMessage => ({ type: 'state', state: store.state, canUndo: store.canUndo, library: cards.library, build, now: Date.now(), motions: store.state.boards[store.state.game].characters.map((c) => cards.motion(store.state.game, c?.id)) });
  let due: NodeJS.Timeout | undefined;
  let sentAt = 0;
  const broadcast = () => {
    due ??= setTimeout(() => {
      [due, sentAt] = [undefined, Date.now()];
      const m = JSON.stringify(stateMessage());
      for (const ws of clients) sendText(ws, m);
    }, Math.max(0, sentAt + SEND_MS - Date.now()));
  };
  store.onChange(broadcast);
  /** The pages that OBS itself has open. */
  const inObs = new Map<WebSocket, string>();
  const obs = new Obs(store, { target: opts.obs ?? null, base: `http://localhost:${opts.port}`, dir: opts.dataDir, retryMs: opts.obsRetryMs, pageMs: opts.obsPageMs, pages: () => new Set(inObs.values()) },
    (status) => { for (const ws of operators) send(ws, { type: 'obs', status }); });

  const alive = new WeakSet<WebSocket>();
  const heartbeat = setInterval(() => {
    for (const ws of clients) {
      if (!alive.has(ws)) { ws.terminate(); continue; }
      alive.delete(ws);
      ws.ping();
      send(ws, { type: 'heartbeat', now: Date.now() });
    }
  }, HEARTBEAT_MS);
  app.addHook('onClose', async () => { obs.stop(); clearTimeout(due); clearInterval(heartbeat); cards.stop(); for (const ws of clients) ws.terminate(); await store.flush(); });

  // A metagame of 80 decks with long Japanese names and pictures is about 30 KB.
  await app.register(websocket, { options: { maxPayload: 64 * 1024 } });
  await app.register(multipart, { limits: { fileSize: 12 * 1024 * 1024, files: 1, fields: 8 } });

  app.addHook('onRequest', async (req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff').header('Content-Security-Policy', "frame-ancestors 'self'");
    const error = refusal(req);
    // Somebody who typed the address reads this in the browser.
    if (error) return reply.code(403).send(/^\/(api|img|ws)\b/.test(req.url) ? { error } : error);
    // Without an Origin a website can still ask for something. It cannot read the answer, but it could keep the server busy.
    if (req.headers['sec-fetch-site'] === 'cross-site' && req.url.startsWith('/api/')) return reply.code(403).send({ error: 'Origin not allowed.' });
    // Answered before the body is read, so nobody can fill the memory with requests to nowhere.
    if (req.is404 && req.method !== 'GET' && req.method !== 'HEAD') return reply.code(404).send({ error: 'Not found.' });
  });

  const perAddress = new Map<string, number>();
  app.get('/ws', { websocket: true }, (ws, req) => {
    let operator = false;
    const sockets = (perAddress.get(req.ip) ?? 0) + 1;
    if (sockets > MAX_SOCKETS && !isLocal(req.ip)) return ws.close(1013, 'Too many pages');
    perAddress.set(req.ip, sockets);
    ws.on('close', () => { const n = perAddress.get(req.ip)! - 1; if (n) perAddress.set(req.ip, n); else perAddress.delete(req.ip); });
    const taps = allowance(TAPS, TAPS_PER_SECOND);
    clients.add(ws);
    alive.add(ws);
    ws.on('pong', () => alive.add(ws));
    const { page } = req.query as { page?: unknown };
    if (typeof page === 'string' && page.length < 100 && isLocal(req.ip) && /\bOBS\//.test(req.headers['user-agent'] ?? '')) inObs.set(ws, page);
    const left = () => { clients.delete(ws); operators.delete(ws); inObs.delete(ws); };
    ws.on('close', left);
    ws.on('error', left);
    ws.on('message', (raw) => {
      if (!operator && !taps.take()) return;
      let msg: ClientMessage;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'auth') {
        const result = checkPin(req.ip, msg.pin);
        operator = result === 'ok';
        send(ws, { type: 'auth', ok: operator, message: operator ? undefined : result === 'wrong' ? 'Wrong PIN.' : 'Too many attempts. Try again in 1 minute.' });
        if (!operator) return void operators.delete(ws);
        operators.add(ws);
        return send(ws, { type: 'obs', status: obs.status });
      }
      if (msg.type === 'action' && msg.action && typeof msg.action === 'object') {
        // Without a PIN, only adding or subtracting score is allowed.
        if (msg.action.type !== 'score' && !operator) return send(ws, { type: 'error', message: 'Operator PIN required.' });
        store.dispatch(msg.action, !operator);
        // The card on stream must not wait behind the gallery's pictures.
        if (operator && (msg.action.type === 'spotlight' || msg.action.type === 'setCard') && typeof msg.action.card?.id === 'string') cards.want(store.state.game, msg.action.card.id);
        return;
      }
      if (msg.type === 'undo') return operator ? store.undo() : send(ws, { type: 'error', message: 'Operator PIN required.' });
    });
    send(ws, stateMessage());
  });

  app.get('/api/info', async () => ({ addresses: lanAddresses(), port: opts.port, cards: cards.counts() }));

  const searches = new Map<string, number>();
  const searching = new Map<string, ReturnType<typeof allowance>>();
  app.get<{ Params: { game: string }; Querystring: { q?: string; kind?: string; colors?: string } }>('/api/cards/:game', async (req, reply) => {
    const { game } = req.params;
    if (!isGame(game)) return reply.code(404).send({ error: 'Unknown game.' });
    for (const [ip, a] of searching) if (ip !== req.ip && a.full()) searching.delete(ip);
    const allowed = searching.get(req.ip) ?? allowance(SEARCH_BURST, SEARCHES_PER_SECOND);
    searching.set(req.ip, allowed);
    // Searches wait in one line for some games, so one phone may not fill it.
    const running = (searches.get(req.ip) ?? 0) + 1;
    if (!isLocal(req.ip) && (running > MAX_SEARCHES || !allowed.take())) return reply.code(429).send({ error: 'Too many searches at once. Wait a moment.' });
    searches.set(req.ip, running);
    reply.raw.on('close', () => { const n = searches.get(req.ip)! - 1; if (n) searches.set(req.ip, n); else searches.delete(req.ip); });
    const kind = (['character', 'battlefield', 'card'] as const).find((k) => k === req.query.kind) ?? null;
    return cards.search(game, String(req.query.q ?? '').slice(0, 100), kind, parseColors(game, req.query.colors), () => reply.raw.destroyed);
  });

  /** Runs before the body is read. No PIN at all is not a guess: any website can make a browser send that. */
  const needsPin = async (req: FastifyRequest, reply: FastifyReply) => {
    const pin = req.headers['x-pin'];
    const check = pin === undefined ? 'wrong' : checkPin(req.ip, pin);
    if (check !== 'ok') return reply.code(check === 'wrong' ? 401 : 429).send({ error: 'Invalid operator PIN.' });
  };

  app.post('/api/upload', { onRequest: needsPin }, async (req, reply) => {
    const file = await req.file();
    if (!file) return reply.code(400).send({ error: 'No file selected.' });
    const bytes = await file.toBuffer(); // usually throws 413 when over the limit
    if (file.file.truncated) return reply.code(413).send({ error: 'File is too large.' });
    const field = (n: string) => { const f = file.fields[n]; return f && !Array.isArray(f) && f.type === 'field' ? String(f.value) : ''; };
    try {
      if (field('kind') === 'logo') {
        // The logo is added right here, so it does not depend on a second message from the browser.
        const full = () => new Error(`${MAX_LOGOS} logos maximum. Remove one first.`);
        if (store.state.logos.length >= MAX_LOGOS) throw full();
        const url = await cards.addLogo(bytes);
        store.dispatch({ type: 'addLogo', url });
        // Another upload can take the last place while this file is being saved.
        if (!store.state.logos.includes(url)) throw full();
        return { url };
      }
      if (field('kind') === 'background') return { url: await cards.addBackground(bytes) };
      const game = field('game');
      const kind = field('kind');
      const name = field('name').trim().slice(0, 120);
      if (!isGame(game) || !['character', 'battlefield', 'card', 'back'].includes(kind)) throw new Error('Invalid upload target.');
      if (!name) throw new Error('A card name is required.');
      const card = await cards.addUpload(game, kind as CardKind, name, bytes, field('replaces') || undefined);
      store.dispatch({ type: 'refreshCard', game, card });
      broadcast();
      return card;
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });

  type MotionRoute = { Params: { game: string; id: string } };
  const refuse = (reply: FastifyReply, err: unknown) => reply.code(400).send({ error: (err as Error).message });
  app.get('/api/videos', { onRequest: needsPin }, async () => ({ folder: resolve(cards.videoDir), files: await cards.videos() }));
  app.post<MotionRoute>('/api/motion/:game/:id', { onRequest: needsPin }, async (req, reply) => {
    const { game, id } = req.params;
    if (!isGame(game)) return reply.code(404).send({ error: 'Unknown game.' });
    const file = await req.file({ limits: { fileSize: MAX_VIDEO_MB * 1024 * 1024 } });
    if (!file) return reply.code(400).send({ error: 'No file selected.' });
    try { await cards.setMotion(game, id, { file: await cards.addVideo(file.filename, file.file) }); } catch (err) { return refuse(reply, err); }
    broadcast();
    return { ok: true };
  });
  app.patch<MotionRoute & { Body: { file?: unknown; focus?: unknown } | null }>('/api/motion/:game/:id', { onRequest: needsPin }, async (req, reply) => {
    const { game, id } = req.params;
    const { file, focus } = req.body ?? {};
    if (!isGame(game)) return reply.code(404).send({ error: 'Unknown game.' });
    if (typeof file !== 'string' && !(typeof focus === 'number' && focus >= 0 && focus <= 100)) return reply.code(400).send({ error: 'Invalid video or position.' });
    try { await cards.setMotion(game, id, typeof file === 'string' ? { file } : { focus: focus as number }); } catch (err) { return refuse(reply, err); }
    broadcast();
    return { ok: true };
  });
  app.delete<MotionRoute>('/api/motion/:game/:id', { onRequest: needsPin }, async (req, reply) => {
    const { game, id } = req.params;
    if (!isGame(game)) return reply.code(404).send({ error: 'Unknown game.' });
    await cards.removeMotion(game, id);
    broadcast();
    return { ok: true };
  });

  app.post<{ Body: { game?: unknown; names?: unknown } | null }>('/api/decks', { onRequest: needsPin, bodyLimit: 128 * 1024 }, async (req, reply) => {
    const { game, names } = req.body ?? {};
    if (!isGame(game)) return reply.code(404).send({ error: 'Unknown game.' });
    if (!Array.isArray(names) || !names.length || names.length > MAX_NAMES || !names.every((n) => typeof n === 'string' && n.length <= 300)) return reply.code(400).send({ error: `Send 1 to ${MAX_NAMES} deck names.` });
    return cards.decks(game, names);
  });

  /** OBS problems are for the operator to read; anything else is a fault in the app. */
  const obsFailed = (reply: FastifyReply, err: unknown) => {
    if (!(err instanceof ObsError)) throw err;
    return reply.code(err.why === 'step' ? 502 : 503).send({ error: err.message });
  };
  app.get('/api/obs', { onRequest: needsPin }, () => obs.fresh());
  app.post('/api/obs/cameras', { onRequest: needsPin }, async (req, reply) => {
    const error = await obs.choose(req.body);
    return error ? reply.code(400).send({ error }) : obs.status;
  });
  app.post<{ Body: { moved?: unknown } | null }>('/api/obs/send', { onRequest: needsPin }, async (req, reply) => {
    const moved = req.body?.moved;
    if (moved !== 'ask' && moved !== 'keep' && moved !== 'replace') return reply.code(400).send({ error: 'Invalid answer about moved items.' });
    try {
      const result = await obs.send(moved);
      return 'moved' in result ? reply.code(409).send(result) : result.status;
    } catch (err) { return obsFailed(reply, err); }
  });
  app.post<{ Body: { scene?: unknown } | null }>('/api/obs/scene', { onRequest: needsPin }, async (req, reply) => {
    const scene = req.body?.scene;
    if (typeof scene !== 'string' || !Object.hasOwn(SCENES, scene)) return reply.code(400).send({ error: 'Unknown scene.' });
    try { return await obs.showScene(scene as SceneId); } catch (err) { return obsFailed(reply, err); }
  });

  await app.register(fastifyStatic, { root: join(opts.dataDir, 'uploads'), prefix: '/img/uploads/', allowedPath: (p) => !p.endsWith('.json') });
  await app.register(fastifyStatic, { root: cards.videoDir, prefix: '/img/videos/', decorateReply: false, allowedPath: (p) => isVideoName(p.replace(/^\//, '')) });
  await app.register(fastifyStatic, { root: join(opts.dataDir, 'legends'), prefix: '/img/legends/', decorateReply: false });
  app.get<{ Params: { game: string; id: string } }>('/img/icon/:game/:id', async (req, reply) => {
    const { game, id } = req.params;
    const icon = isGame(game) && COLORS[game].some((c) => c.id === id) ? cards.icon(game, id) : null;
    if (!icon) return reply.code(404).send({ error: 'No logo yet.' });
    // Some are SVG files from other sites, which could hold a script.
    return reply.header('Cache-Control', 'no-cache').header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox").sendFile(icon.file, icon.dir);
  });
  app.get<{ Params: { game: string } }>('/img/back/:game', async (req, reply) => {
    const back = isGame(req.params.game) ? cards.back(req.params.game) : null;
    if (!back) return reply.code(404).send({ error: 'No card back image yet.' });
    return reply.header('Cache-Control', 'no-cache').sendFile(back.file, back.dir);
  });
  app.get<{ Params: { game: string; id: string }; Querystring: { s?: string } }>('/img/card/:game/:id', async (req, reply) => {
    const { game, id } = req.params;
    const thumb = isGame(game) && req.query.s === '1' ? cards.thumbnail(game, id) : null;
    if (thumb && 'url' in thumb) return reply.header('Cache-Control', 'no-store').redirect(thumb.url);
    const file = thumb?.file ?? (isGame(game) ? await cards.image(game, id) : null);
    if (!file) return reply.code(404).send({ error: 'Image not available.' });
    return reply.header('Cache-Control', 'public, max-age=604800').sendFile(file, join(opts.dataDir, 'cache'));
  });

  if (opts.distDir && existsSync(opts.distDir)) {
    await app.register(fastifyStatic, { root: opts.distDir, prefix: '/', decorateReply: false, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.method !== 'GET' || /^\/(api|img|ws|assets)\b/.test(req.url)) return reply.code(404).send({ error: 'Not found.' });
      return reply.header('Cache-Control', 'no-cache').sendFile('index.html', opts.distDir!);
    });
  }
  return { app, store };
}
