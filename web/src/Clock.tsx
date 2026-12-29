import { useEffect, useState } from 'react';
import { clockText, timeLeft, type Timer } from '../../shared/timer.ts';

/** Time left in ms. Re-renders the caller when the shown second changes, and only while the timer runs. */
export function useTimeLeft(t: Timer, skew: number) {
  const [, tick] = useState(0);
  const now = () => timeLeft(t, Date.now() + skew);
  useEffect(() => {
    if (t.endsAt === null) return;
    let timer: ReturnType<typeof setTimeout>;
    // 20 ms past the change, so an early timeout never costs a second render.
    const wait = () => { const ms = now(); if (ms > 0) timer = setTimeout(() => { tick((n) => n + 1); wait(); }, (ms % 1000) + 20); };
    wait();
    return () => clearTimeout(timer);
  }, [t.endsAt, skew]);
  return now();
}

function Running({ timer, skew }: { timer: Timer; skew: number }) {
  const left = useTimeLeft(timer, skew);
  // The word makes the end readable without the colour.
  return <span className={`clock ${left > 0 ? '' : 'over'}`} role="timer">{left <= 0 && <b>Time</b>}{clockText(left)}</span>;
}

/** The round timer. Nothing at all while the timer is off. */
export const Clock = (p: { timer: Timer; skew: number }) => (p.timer.enabled ? <Running {...p} /> : null);
