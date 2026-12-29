import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react';

const HOLD_MS = 450;
const REPEAT_MS = 600;

/**
 * Tap = 1. Hold = 5, repeating while held. Counted from the finger that pressed this button,
 * not from `click`, because browsers drop `click` when two players touch the screen at once.
 */
export function HoldButton({ sign, hold, onChange, disabled, label, className, children }: { sign: 1 | -1; hold: boolean; onChange: (delta: number) => void; disabled: boolean; label: string; className?: string; children: ReactNode }) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const finger = useRef<number | null>(null);
  const held = useRef(false);
  const change = useRef(onChange);
  change.current = onChange;
  const stop = () => { clearTimeout(timer.current); finger.current = null; };
  useEffect(() => { if (disabled) stop(); }, [disabled]);
  useEffect(() => stop, []);
  const down = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || disabled || finger.current !== null) return;
    // Touches are captured by the button automatically; released so a finger sliding off is noticed.
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    finger.current = e.pointerId;
    held.current = false;
    clearTimeout(timer.current);
    if (!hold) return;
    const fire = () => { held.current = true; change.current(sign * 5); timer.current = setTimeout(fire, REPEAT_MS); };
    timer.current = setTimeout(fire, HOLD_MS);
  };
  const leave = (e: PointerEvent) => { if (e.pointerId === finger.current) stop(); };
  const up = (e: PointerEvent) => {
    if (e.pointerId !== finger.current) return;
    stop();
    if (!held.current) onChange(sign);
  };
  return (
    <button
      disabled={disabled} aria-label={label} className={className}
      onPointerDown={down} onPointerUp={up} onPointerLeave={leave} onPointerCancel={leave}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => { if (e.detail === 0) onChange(sign); }} // keyboard
    >{children}</button>
  );
}
