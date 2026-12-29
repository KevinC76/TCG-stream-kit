import { useState } from 'react';
import { FORMATS } from '../../../shared/formats.ts';
import { GAMES, MAX_LOGOS, starts, table, type GameId, type MatchState } from '../../../shared/game.ts';
import { fitLogo } from '../logo.ts';
import { upload } from '../useMatch.ts';
import type { Ask } from './dialogs.tsx';
import { Field, type Match } from './fields.tsx';

function BackUpload({ game }: { game: GameId }) {
  const [note, setNote] = useState('');
  const send = async (f?: File) => {
    if (!f) return;
    try { await upload({ game, kind: 'back', name: `${GAMES[game].label} card back` }, f); setNote('Saved and now used on the overlay.'); } catch (err) { setNote((err as Error).message); }
  };
  return (
    <details>
      <summary>Replace the {GAMES[game].label} card back</summary>
      <input type="file" aria-label="Card back image" accept="image/png,image/jpeg,image/webp" onChange={(e) => send(e.target.files?.[0])} />
      <p role="status">{note}</p>
    </details>
  );
}

export function MatchPanel({ m, s, ask }: { m: Match; s: MatchState; ask: (a: Ask) => void }) {
  const g = GAMES[s.game];
  const { board, format, sides } = table(s);
  const [logoError, setLogoError] = useState('');
  const played = s.gameWins.some((n) => n > 0);
  const changeFormat = (id: string) => {
    const run = () => m.act({ type: 'setFormat', format: id });
    if (!played && board.scores.slice(0, sides).every((n, i) => n === starts(s.game, board)[i])) return run();
    ask({ title: 'Change format?', text: 'The score goes back to its starting value and game wins go back to 0. A timer that is not in use takes the round time of the new format.', yes: 'Change format', run });
  };
  const newMatch = () => ask({
    title: 'Start a new match?', text: 'Player names, score, cards, game wins and round wins are cleared. The format, event and logos stay.',
    yes: 'Start new match', run: () => m.act({ type: 'newMatch' }),
  });
  const sendLogos = async (files: File[]) => {
    setLogoError('');
    try { for (const f of files) await upload({ kind: 'logo' }, await fitLogo(f)); } catch (err) { setLogoError((err as Error).message); }
  };
  return (
    <section className="panel match" id="match">
      <h2>Match</h2>
      <label className="field"><span>Format</span>
        <select value={format.id} onChange={(e) => changeFormat(e.target.value)}>
          {FORMATS[s.game].map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
      </label>
      {!format.team && (
        <label className="field"><span>Players</span>
          <select value={board.players} onChange={(e) => m.act({ type: 'setNumber', field: 'players', value: Number(e.target.value) })}>{[2, 3, 4].map((n) => <option key={n}>{n}</option>)}</select>
        </label>
      )}
      <Field label="Event name" value={s.eventName} onSave={(value) => m.act({ type: 'setText', field: 'eventName', value })} />
      <Field label="Round label" value={s.roundLabel} onSave={(value) => m.act({ type: 'setText', field: 'roundLabel', value })} />
      <Field label="Games to win (Bo3 = 2)" number value={board.winsNeeded} onSave={(v) => m.act({ type: 'setNumber', field: 'winsNeeded', value: Number(v) })} />
      {g.target
        ? <Field label="Points to win" number value={board.target} onSave={(v) => m.act({ type: 'setNumber', field: 'target', value: Number(v) })} />
        : <Field label={s.game === 'one-piece' ? 'Starting life without a Leader' : `Starting ${g.counter.toLowerCase()} (applies on reset)`} number value={board.start} onSave={(v) => m.act({ type: 'setNumber', field: 'start', value: Number(v) })} />}
      <div className="row">
        <button className="btn" onClick={() => m.act({ type: 'resetScores' })}>Reset {g.counter.toLowerCase()}</button>
        {sides === 2 && <button className="btn" onClick={() => m.act({ type: 'swapSides' })}>Swap sides</button>}
        <button className="btn" onClick={newMatch}>New match</button>
      </div>
      <div className="logos">
        <label className="field"><span>Store and sponsor logos ({s.logos.length}/{MAX_LOGOS})</span>
          <input type="file" multiple disabled={s.logos.length >= MAX_LOGOS} accept="image/png,image/jpeg,image/webp" onChange={(e) => { const input = e.target; void sendLogos([...(input.files ?? [])]).then(() => { input.value = ''; }); }} />
        </label>
        {s.logos.length > 0 && (
          <ul>{s.logos.map((url, i) => <li key={url}><img src={url} alt={`Logo ${i + 1}`} /><button className="link" aria-label={`Remove logo ${i + 1}`} onClick={() => m.act({ type: 'removeLogo', url })}>Remove</button></li>)}</ul>
        )}
      </div>
      <BackUpload key={s.game} game={s.game} />
      {logoError && <p className="error" role="alert">{logoError}</p>}
    </section>
  );
}
