import { useCallback, useEffect, useRef, useState } from 'react';
import type { Action, ClientMessage, MatchState, ServerMessage } from '../../shared/game.ts';

const PIN_KEY = 'overlay-pin';
const SILENCE_MS = 10_000;

/** Koneksi ke server. Tersambung ulang sendiri dan selalu mengambil state terbaru. */
export function useMatch() {
  const [state, setState] = useState<MatchState | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [library, setLibrary] = useState(0);
  const [online, setOnline] = useState(false);
  const [operator, setOperator] = useState(false);
  const [message, setMessage] = useState('');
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
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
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
      // Wi-Fi yang putus sering tidak memicu event close, jadi keheningan dianggap putus.
      drop = end;
      const feed = () => { heard = Date.now(); clearTimeout(watchdog); watchdog = setTimeout(end, SILENCE_MS); };
      feed();
      ws.onopen = () => {
        retry = 0;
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
          if (build !== null && m.build !== build) return location.reload();
          build = m.build; setState(m.state); setCanUndo(m.canUndo); setLibrary(m.library); setOnline(true);
        }
        if (m.type === 'error') setMessage(m.message);
        if (m.type === 'auth') {
          setOperator(m.ok);
          setMessage(m.message ?? '');
          if (m.ok && triedPin.current) sessionStorage.setItem(PIN_KEY, triedPin.current);
          else sessionStorage.removeItem(PIN_KEY);
        }
      };
    };
    connect();
    // Laptop yang baru bangun atau tab yang baru dibuka lagi tidak menunggu; langsung cek dan sambung ulang.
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
    // Ketukan saat offline sengaja dibuang supaya tidak terkirim terlambat.
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify(m));
  }, []);
  const act = useCallback((action: Action) => send({ type: 'action', action }), [send]);
  const undo = useCallback(() => send({ type: 'undo' }), [send]);
  const login = useCallback((pin: string) => { triedPin.current = pin; send({ type: 'auth', pin }); }, [send]);

  return { state, library, canUndo, online, operator, message, act, undo, login };
}

export async function upload(fields: Record<string, string>, file: File) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  body.append('file', file); // harus terakhir: server membaca field sebelum file
  const res = await fetch('/api/upload', { method: 'POST', body, headers: { 'x-pin': sessionStorage.getItem(PIN_KEY) ?? '' } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(res.status === 413 ? 'File terlalu besar (maksimal 12 MB).' : data.error ?? 'Upload gagal.');
  return data;
}
