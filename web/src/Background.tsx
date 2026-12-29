import type { GameId } from '../../shared/game.ts';
import { SCENE_IDS, backgroundOf, type Background as Look, type SceneId } from '../../shared/scenes.ts';
import { Picture, useStage } from './Overlay.tsx';
import { useMatch } from './useMatch.ts';

/** Draws one background. Nothing here moves, so it costs one paint. */
export function Backdrop({ background: b, game }: { background: Look; game: GameId }) {
  switch (b.kind) {
    case 'theme': return <div className="bg" data-theme={game}><div className="glow" /><div className="shape" /></div>;
    case 'solid': return <div className="bg" style={{ background: b.color }} />;
    case 'gradient': return <div className="bg" style={{ background: `linear-gradient(135deg, ${b.from}, ${b.to})` }} />;
    case 'picture': return <div className="bg"><Picture key={b.url} src={b.url} /><div className="dark" style={{ opacity: b.dark / 100 }} /></div>;
    case 'transparent': return null;
  }
}

/** Its own page, because in OBS it lies behind the camera. */
export function Background({ scene }: { scene?: string }) {
  const { state } = useMatch();
  const stage = useStage();
  if (!state) return null;
  const { scenes } = state;
  const background = SCENE_IDS.includes(scene as SceneId) ? backgroundOf(scenes, scene as SceneId) : scenes.backgrounds.all;
  return <div className="ov" data-game={state.game} style={stage}><Backdrop background={background} game={state.game} /></div>;
}
