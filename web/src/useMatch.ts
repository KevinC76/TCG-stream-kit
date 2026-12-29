import { useCallback, useEffect, useRef, useState } from 'react';
import type { Action, ClientMessage, MatchState, Motion, ServerMessage } from '../../shared/game.ts';
import type { ObsStatus, SceneId } from '../../shared/scenes.ts';

const PIN_KEY = 'overlay-pin';
const SILENCE_MS = 10_000;

/** Connection to the server. Reconnects by itself and always takes the latest state. */
export function useMatch() {
  const [state, setState] = useState<MatchState | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [library, setLibrary] = useState(0);
  const [motions, setMotions] = useState<(Motion | null)[]>([]);
  /** Server time minus this device's time, so a phone with a wrong clock still shows the right timer. */
  const [skew, setSkew] = useState(0);
  // Small differences are network delay; ignoring them saves a redraw.
  const sync = (now: number) => setSkew((old) => { const next = now - Date.now(); return Math.abs(next - old) > 250 ? next : old; });
  const [online, setOnline] = useState(false);
  const [operator, setOperator] = useState(false);
  const [message, setMessage] = useState('');
  /** null until the server answers. */
  const [obs, putObs] = useState<ObsStatus | null>(null);
  const setObs = useCallback((next: ObsStatus) => putObs((now) => (now && next.seq < now.seq ? now : next)), []);
  const socket = useRef<WebSocket | null>(null);
  const triedPin = useRef<string | null>(null);

  useEffect(() => {
    let stopped = false;
    let retry = 0;
    let timer: ReturnType<typeof setTimeout>;
    let watchdog: ReturnType<typeof setTimeout>;
    let heard = 0;
    let build: string | null = null;
    let drop = () => {};

    const connect = () => {
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?page=${encodeURIComponent(location.pathname)}`);
      socket.current = ws;
      let ended = false;
      const end = () => {
        if (ended) return;
        ended = true;
        clearTimeout(watchdog);
        if (stopped) return;
        setOnline(false);
        setOperator(false);
        ws.close();
        timer = setTimeout(connect, Math.min(4000, 400 * 2 ** retry++));
      };
      // Lost Wi-Fi often fires no close event, so silence counts as a disconnect.
      drop = end;
      const feed = () => { heard = Date.now(); clearTimeout(watchdog); watchdog = setTimeout(end, SILENCE_MS); };
      feed();
      ws.onopen = () => {
        feed();
        const pin = sessionStorage.getItem(PIN_KEY);
        if (pin && location.pathname.startsWith('/control')) { triedPin.current = pin; ws.send(JSON.stringify({ type: 'auth', pin })); }
      };
      ws.onclose = end;
      ws.onerror = end;
      ws.onmessage = (e) => {
        if (ended) return;
        feed();
        const m = JSON.parse(e.data) as ServerMessage;
        if (m.type === 'state') {
          // Not in onopen: a server with too many pages opens the connection and closes it at once.
          retry = 0;
          if (build !== null && m.build !== build) return location.reload();
          build = m.build; setState(m.state); setCanUndo(m.canUndo); setLibrary(m.library); setMotions(m.motions); sync(m.now); setOnline(true);
        }
        if (m.type === 'heartbeat') sync(m.now);
        if (m.type === 'error') setMessage(m.message);
        if (m.type === 'obs') setObs(m.status);
        if (m.type === 'auth') {
          setOperator(m.ok);
          setMessage(m.message ?? '');
          if (m.ok && triedPin.current) sessionStorage.setItem(PIN_KEY, triedPin.current);
          else sessionStorage.removeItem(PIN_KEY);
        }
      };
    };
    connect();
    // A laptop that just woke up or a reopened tab does not wait; it checks and reconnects at once.
    const wake = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - heard > 6000) { retry = 0; drop(); }
    };
    document.addEventListener('visibilitychange', wake);
    addEventListener('online', wake);
    addEventListener('pageshow', wake);
    return () => {
      document.removeEventListener('visibilitychange', wake);
      removeEventListener('online', wake);
      removeEventListener('pageshow', wake);
      stopped = true; clearTimeout(timer); clearTimeout(watchdog); socket.current?.close();
    };
  }, []);

  const send = useCallback((m: ClientMessage) => {
    // Taps made while offline are dropped on purpose so they never arrive late.
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(m));
  }, []);
  const act = useCallback((action: Action) => send({ type: 'action', action }), [send]);
  const undo = useCallback(() => send({ type: 'undo' }), [send]);
  const login = useCallback((pin: string) => { triedPin.current = pin; send({ type: 'auth', pin }); }, [send]);

  return { state, library, motions, skew, canUndo, online, operator, message, obs, setObs, act, undo, login };
}

export async function upload(fields: Record<string, string>, file: File) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  body.append('file', file); // must come last: the server reads the fields before the file
  const res = await fetch('/api/upload', { method: 'POST', body, headers: { 'x-pin': sessionStorage.getItem(PIN_KEY) ?? '' } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(res.status === 413 ? 'File is too large (12 MB maximum).' : data.error ?? 'Upload failed.');
  return data;
}

const pinHeader = (): Record<string, string> => ({ 'x-pin': sessionStorage.getItem(PIN_KEY) ?? '' });

/** The store's own video folder on the server laptop. */
export async function listVideos(): Promise<{ folder: string; files: string[] }> {
  const res = await fetch('/api/videos', { headers: pinHeader() });
  if (!res.ok) throw new Error('Could not load the video list.');
  return res.json();
}

/** Hero video for the waiting screen, linked to the card: a new file, one from the folder, a new hero position, or null to unlink it. */
export async function saveMotion(game: string, card: string, change: File | { file: string } | { focus: number } | null) {
  const headers = pinHeader();
  let body: FormData | string | undefined;
  if (change instanceof File) { body = new FormData(); body.append('file', change); }
  else if (change) { body = JSON.stringify(change); headers['content-type'] = 'application/json'; }
  const res = await fetch(`/api/motion/${game}/${encodeURIComponent(card)}`, { method: change instanceof File ? 'POST' : change ? 'PATCH' : 'DELETE', body, headers });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Could not save the video.');
}

/** The card behind each deck name, or null when no card has that name. */
export async function findDecks(game: string, names: string[]): Promise<Record<string, { name: string; image: string | null } | null>> {
  const res = await fetch('/api/decks', { method: 'POST', headers: { ...pinHeader(), 'content-type': 'application/json' }, body: JSON.stringify({ game, names }) });
  if (!res.ok) throw new Error('Could not look up the pictures.');
  return res.json();
}

/** Everything that talks to OBS. The server does the work; the OBS password never reaches the browser. */
async function callObs(path: string, body?: object): Promise<ObsStatus | { moved: string[] }> {
  const headers = pinHeader();
  if (body) headers['content-type'] = 'application/json';
  const res = await fetch(`/api/obs${path}`, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body) }).catch(() => { throw new Error('Could not reach the scoreboard. Check that the Start window is open.'); });
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !(res.status === 409 && Array.isArray(data.moved))) throw new Error(data.error ?? 'OBS did not answer.');
  return data;
}
export const getObs = () => callObs('');
export const saveCameras = (chosen: ObsStatus['chosen']) => callObs('/cameras', chosen);
export const showScene = (scene: SceneId) => callObs('/scene', { scene });
/** `ask` answers with the names of things that were moved by hand, and changes nothing. */
export const sendToObs = (moved: 'ask' | 'keep' | 'replace') => callObs('/send', { moved });
