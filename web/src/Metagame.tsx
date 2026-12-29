import type { CSSProperties } from 'react';
import { COLORS } from '../../shared/colors.ts';
import { GAMES, table } from '../../shared/game.ts';
import { chartRows, share } from '../../shared/metagame.ts';
import { backgroundOf } from '../../shared/scenes.ts';
import { Backdrop } from './Background.tsx';
import { thumb } from './control/fields.tsx';
import { Picture, useStage } from './Overlay.tsx';
import { useMatch } from './useMatch.ts';

const inkOf = (id: string) => COLORS.lorcana.find((c) => c.id === id)?.hex;
/** The largest share fills this much of the track, so its number still fits beside it. */
const FULL = 86;

/** How many players brought each deck. */
export function Metagame() {
  const { state } = useMatch();
  const stage = useStage();
  if (!state) return null;
  const m = state.metagame;
  // The list can be from another game than the one on the table now.
  const game = m?.game ?? state.game;
  const { rows, other } = m ? chartRows(m) : { rows: [], other: 0 };
  const max = Math.max(other, ...rows.map((r) => r.count));
  const art = rows.some((r) => r.image);
  const { format } = table(state);
  const about = m && [state.eventName, game === state.game ? format.label.replace(/ \(.*\)$/, '') : GAMES[game].label, `${m.total} ${m.total === 1 ? 'player' : 'players'}`].filter(Boolean).join(' · ');
  const track = (count: number, i: number) => <div className="track"><span className="fill" style={{ width: `${(FULL * count) / max}%`, animationDelay: `${i * 50}ms` } as CSSProperties} /><b>{share(count, m!.total)}</b></div>;
  return (
    <div className="ov" data-game={game} style={stage}>
      <Backdrop background={backgroundOf(state.scenes, 'metagame')} game={game} />
      {m && (
        <main className="sheet">
          <header><h1>Metagame</h1><p>{about}</p></header>
          <ul className={`mg ${art ? 'art' : ''}`} data-n={rows.length + (other ? 1 : 0) <= 6 ? 'few' : undefined}>
            {rows.map((r, i) => { const inks = game === 'lorcana' && r.colors.length > 0; return (
              <li key={r.name}>
                {art && <span className="pic">{r.image && <Picture key={r.image} src={thumb(r.image)} />}</span>}
                <div className={`name ${r.name.length > (art ? 26 : 30) ? 'long' : ''}`}>
                  {inks && <span className="inks" aria-hidden>{r.colors.map((c) => <i key={c} style={{ background: inkOf(c) }} />)}</span>}
                  <span>{inks ? r.name.replace(/\s*\/\s*/g, ' / ') : r.name}</span>
                </div>
                {track(r.count, i)}
              </li>
            ); })}
            {other > 0 && <li className="other">{art && <span className="pic none" />}<div className="name"><span>Other</span></div>{track(other, rows.length)}</li>}
          </ul>
        </main>
      )}
    </div>
  );
}
