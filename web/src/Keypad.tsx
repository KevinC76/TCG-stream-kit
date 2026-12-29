import { useEffect, useState, type ReactNode } from 'react';
import { maxScore, type GameId } from '../../shared/game.ts';
import { HoldButton } from './HoldButton.tsx';

/** For scores in the thousands: type an amount, then − or +. The whole amount is sent as one change. */
export function Keypad({ game, score, start, name, disabled, onChange }: { game: GameId; score: number; start: number; name: string; disabled: boolean; onChange: (delta: number, from?: number) => void }) {
  const [amount, setAmount] = useState(0);
  const max = maxScore(game);
  // Back at the starting total means a new game, where a half-typed amount has no business.
  useEffect(() => { if (score === start) setAmount(0); }, [score, start]);
  const type = (next: (n: number) => number) => setAmount((n) => { const v = next(n); return v > max ? n : v; });
  const send = (sign: 1 | -1) => { onChange(sign * amount); setAmount(0); };
  // HoldButton, not a plain button: both players may tap at the same moment.
  const key = (text: ReactNode, label: string, run: () => void, className = '', off = false) => (
    <HoldButton key={label} sign={1} hold={false} disabled={disabled || off} className={className} label={`${label}, ${name}`} onChange={run}>{text}</HoldButton>
  );
  const digit = (n: number) => key(n, `${n}`, () => type((v) => v * 10 + n));
  const quick = (n: number) => key(n, `Amount plus ${n}`, () => type((v) => v + n), 'quick');
  // Life Points are whole numbers: after halving an odd total, what is left is rounded up.
  const lost = Math.floor(score / 2);
  return (
    <>
      <output aria-live="polite">{score}</output>
      <output className={`amount ${amount ? '' : 'none'}`} aria-label={`Amount, ${name}`}>{amount}</output>
      <div className="pad">
        {[7, 8, 9].map(digit)}{quick(1000)}{key('−', 'Subtract', () => send(-1), 'sign', !amount)}
        {[4, 5, 6].map(digit)}{quick(500)}
        {[1, 2, 3].map(digit)}{quick(100)}{key('+', 'Add', () => send(1), 'sign', !amount)}
        {key('00', '00', () => type((v) => v * 100))}{digit(0)}{key('⌫', 'Delete last digit', () => type((v) => Math.floor(v / 10)))}
        {key('Half', 'Halve Life Points', () => onChange(-lost, score), 'quick', !lost)}
      </div>
    </>
  );
}
