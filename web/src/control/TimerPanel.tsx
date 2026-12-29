import type { Timer, TimerAction } from '../../../shared/timer.ts';
import { MAX_MINUTES } from '../../../shared/timer.ts';
import { Clock, useTimeLeft } from '../Clock.tsx';
import { Field, type Match } from './fields.tsx';

/** On its own, so only this button follows the clock. */
function StartPause({ m, timer }: { m: Match; timer: Timer }) {
  const over = useTimeLeft(timer, m.skew) <= 0;
  const running = timer.endsAt !== null && !over;
  return <button className="btn primary" disabled={over} onClick={() => m.act({ type: 'timer', op: running ? 'pause' : 'start' })}>{running ? 'Pause' : 'Start'}</button>;
}

export function TimerPanel({ m, timer }: { m: Match; timer: Timer }) {
  const act = (a: { op: 'on' | 'off' | 'reset' } | { op: 'add' | 'length'; minutes: number }) => m.act({ type: 'timer', ...a } as TimerAction);
  return (
    <section className="panel" id="timer">
      <div className="spot-head">
        <h2>Round timer</h2>
        <label className="switch"><input type="checkbox" role="switch" checked={timer.enabled} onChange={(e) => act({ op: e.target.checked ? 'on' : 'off' })} />Use timer</label>
      </div>
      {timer.enabled ? (
        <div className="timer-set">
          <Clock timer={timer} skew={m.skew} />
          <div className="row">
            <StartPause m={m} timer={timer} />
            <button className="btn" onClick={() => act({ op: 'reset' })}>Reset</button>
            <button className="btn" onClick={() => act({ op: 'add', minutes: -1 })}>−1 min</button>
            <button className="btn" onClick={() => act({ op: 'add', minutes: 1 })}>+1 min</button>
          </div>
          <Field label={`Length in minutes (1–${MAX_MINUTES})`} number value={timer.minutes} onSave={(v) => act({ op: 'length', minutes: Number(v) })} />
        </div>
      ) : null}
      <p className="hint">{timer.enabled ? 'A new length also resets the clock. Undo does not change a clock in use.' : timer.byFormat ? 'This format has no time limit, so the timer is hidden. It comes back with the next timed format, or turn it on here.' : 'The timer is off and hidden on every screen.'}</p>
    </section>
  );
}
