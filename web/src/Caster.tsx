import type { CSSProperties } from 'react';
import { GAMES } from '../../shared/game.ts';
import { casterCamera } from '../../shared/scenes.ts';
import { Clock } from './Clock.tsx';
import { Logos, useStage } from './Overlay.tsx';
import { useMatch } from './useMatch.ts';

/** Names over the caster cameras. No match score here, on purpose. */
export function Caster() {
  const { state, skew } = useMatch();
  const stage = useStage();
  if (!state) return null;
  const { show, casters, casterCameras: count } = state.scenes;
  return (
    <div className="ov cs" data-game={state.game} style={{ ...stage, '--top': `${casterCamera(0, count).y}px` } as CSSProperties}>
      {(show.eventName || state.timer.enabled) && <div className="cs-top"><div>{show.eventName && <p>{state.eventName || GAMES[state.game].label}</p>}<Clock timer={state.timer} skew={skew} /></div></div>}
      {casters.slice(0, count).map(({ name, handle }, i) => {
        const cam = casterCamera(i as 0 | 1, count);
        return name.trim() && (
          <div key={i} className="cs-name" style={{ left: cam.x, bottom: `calc(100% - ${cam.y + cam.height - 32}px)`, maxWidth: cam.width - 64 }}>
            <strong className={name.length > 22 ? 'long' : ''}>{name}</strong>
            {handle.trim() && <span>{handle}</span>}
          </div>
        );
      })}
      {show.logos && <Logos urls={state.logos} />}
    </div>
  );
}
