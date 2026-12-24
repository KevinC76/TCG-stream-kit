import { useEffect, useRef, type ReactNode } from 'react';

const HOLD_MS = 450;
const REPEAT_MS = 600;

/** Ketuk = 1. Tahan = 5, dan berulang selama masih ditahan. */
export function HoldButton({ sign, hold, onChange, disabled, label, children }: { sign: 1 | -1; hold: boolean; onChange: (delta: number) => void; disabled: boolean; label: string; children: ReactNode }) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const held = useRef(false);
  const change = useRef(onChange);
  change.current = onChange;
  const stop = () => clearTimeout(timer.current);
  useEffect(() => { if (disabled) stop(); }, [disabled]);
  useEffect(() => stop, []);
  const start = () => {
    held.current = false;
    stop();
    if (!hold || disabled) return;
    const fire = () => { held.current = true; change.current(sign * 5); timer.current = setTimeout(fire, REPEAT_MS); };
    timer.current = setTimeout(fire, HOLD_MS);
  };
  return (
    <button
      disabled={disabled} aria-label={label}
      onPointerDown={(e) => { if (e.button === 0) start(); }}
      onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => { stop(); if (held.current) held.current = false; else onChange(sign); }}
    >{children}</button>
  );
}
