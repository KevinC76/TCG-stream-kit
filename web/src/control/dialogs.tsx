import { useEffect, useRef, useState } from 'react';
import type { Match } from './fields.tsx';

export interface Ask { title: string; text: string; yes: string; run: () => void }

/** Only for actions that erase match data; Undo is enough for the rest. */
export function Confirm({ ask, enabled, onClose }: { ask: Ask | null; enabled: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (ask) ref.current?.showModal(); else ref.current?.close(); }, [ask]);
  return (
    <dialog ref={ref} className="confirm" onClose={onClose} aria-labelledby="confirm-title" aria-describedby="confirm-text">
      {ask && (
        <>
          <h2 id="confirm-title">{ask.title}</h2>
          <p id="confirm-text">{ask.text}</p>
          <div className="row">
            <button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn primary" disabled={!enabled} onClick={() => { ask.run(); onClose(); }}>{ask.yes}</button>
          </div>
        </>
      )}
    </dialog>
  );
}

export function Login({ m }: { m: Match }) {
  const [pin, setPin] = useState('');
  return (
    <main className="login">
      <form onSubmit={(e) => { e.preventDefault(); m.login(pin); }}>
        <h1>Operator</h1>
        <p>The PIN is shown in the terminal window on the server laptop.</p>
        <input autoFocus inputMode="numeric" autoComplete="off" aria-label="PIN" value={pin} onChange={(e) => setPin(e.target.value)} />
        <button className="btn primary" disabled={!m.online || !pin}>Sign in</button>
        <p className="error" role="alert">{m.online ? m.message : 'Connecting to the server…'}</p>
      </form>
    </main>
  );
}
