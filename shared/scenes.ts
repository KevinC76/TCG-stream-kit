/** What the stream looks like: scenes, layouts, camera places, backgrounds and casters. */

/** Every scene the app makes in OBS. */
export const SCENES = {
  match: { label: 'Match', obs: 'TCG Match' },
  caster: { label: 'Caster', obs: 'TCG Caster' },
  waiting: { label: 'Waiting', obs: 'TCG Waiting Screen' },
  metagame: { label: 'Metagame', obs: 'TCG Metagame' },
  bracket: { label: 'Top cut', obs: 'TCG Top Cut' },
} as const;
export type SceneId = keyof typeof SCENES;
export const SCENE_IDS = Object.keys(SCENES) as SceneId[];
/** The match scene for 3-4 players, where the camera sits between the bars. */
export const MULTI_SCENE = 'TCG Match (3-4 players)';

export const LAYOUTS = {
  right: { label: 'Right column', hint: 'Card and logos beside the table' },
  full: { label: 'Full camera', hint: 'Slim bar at the bottom' },
  sides: { label: 'Two sides', hint: 'Players left and right' },
  faces: { label: 'Player cameras', hint: 'Players’ faces left and right' },
} as const;
export type Layout = keyof typeof LAYOUTS;

/** Four corner panels would hide the table when the camera fills the screen, and there are two player cameras. */
export const allowsLayout = (layout: Layout, sides: number) => (layout !== 'full' && layout !== 'faces') || sides <= 2;
export const layoutFor = (layout: Layout, sides: number): Layout => (allowsLayout(layout, sides) ? layout : layout === 'faces' ? 'sides' : 'right');

export type Background =
  /** The built-in look of the active game. */
  | { kind: 'theme' }
  | { kind: 'solid'; color: string }
  | { kind: 'gradient'; from: string; to: string }
  /** dark = 0-90, how much the picture is darkened, in percent. */
  | { kind: 'picture'; url: string; dark: number }
  | { kind: 'transparent' };

export interface Caster { name: string; handle: string }
/** The timer is not here: it has its own switch, state.timer.enabled. */
export interface Show { card: boolean; logos: boolean; roundWins: boolean; eventName: boolean }

export interface Scenes {
  /** On the stream now. */
  layout: Layout;
  /** Picked by the operator. It becomes `layout` when the cameras move too, so they never disagree. */
  nextLayout: Layout;
  show: Show;
  casters: [Caster, Caster];
  casterCameras: 1 | 2;
  /** `all` is used by every scene without its own background. */
  backgrounds: { all: Background } & Partial<Record<SceneId, Background>>;
}

export type SceneAction =
  | { type: 'pickLayout'; layout: Layout }
  /** Puts the picked layout on the stream. The server also does this after Send to OBS. */
  /** Send names what it sent, because another operator may have picked something else meanwhile. */
  | { type: 'applyLayout'; layout?: Layout; casterCameras?: 1 | 2 }
  | { type: 'show'; part: keyof Show; on: boolean }
  | { type: 'caster'; index: 0 | 1; field: keyof Caster; value: string }
  | { type: 'casterCameras'; count: 1 | 2 }
  /** null: this scene uses the background for all scenes again. */
  | { type: 'background'; scene: SceneId | 'all'; background: Background | null };

export const newScenes = (): Scenes => ({
  layout: 'right', nextLayout: 'right',
  show: { card: true, logos: true, roundWins: true, eventName: true },
  casters: [{ name: '', handle: '' }, { name: '', handle: '' }], casterCameras: 1,
  // The dark tone that OBS drew behind the camera before backgrounds existed.
  backgrounds: { all: { kind: 'solid', color: '#14171c' } },
});

export const backgroundOf = (s: Scenes, scene: SceneId): Background => s.backgrounds[scene] ?? s.backgrounds.all;

export interface Rect { x: number; y: number; width: number; height: number }

/** Place of the table camera on a 1920x1080 canvas. Must match the space the overlay leaves free. */
export function tableCamera(layout: Layout, sides: number, show: Pick<Show, 'card' | 'logos'>): Rect {
  const l = layoutFor(layout, sides);
  if (l === 'full') return { x: 0, y: 0, width: 1920, height: 1080 };
  if (l === 'sides' || l === 'faces') return { x: 320, y: 180, width: 1280, height: 720 };
  // Without card and logos there is no right column, so the camera moves to the middle.
  const x = show.card || show.logos ? 0 : 240;
  return sides > 2 ? { x, y: 237, width: 1440, height: 594 } : { x, y: 0, width: 1440, height: 810 };
}

/** Place of a player's face in Player cameras. Must match the hole in the panel of the overlay. */
export const playerCamera = (side: 0 | 1): Rect => ({ x: side === 0 ? 0 : 1600, y: 0, width: 320, height: 500 });

export function casterCamera(index: 0 | 1, count: 1 | 2): Rect {
  if (count === 1) return { x: 256, y: 144, width: 1408, height: 792 };
  return { x: index === 0 ? 48 : 984, y: 207, width: 888, height: 666 };
}

/** What the operator page knows about OBS. Sent to signed-in operators only. */
export interface ObsStatus {
  /** Goes up with every change, because an answer to a request can arrive after a newer status. */
  seq: number;
  connected: boolean;
  /** Why it is not connected, in words an operator can act on. */
  problem: string | null;
  /** The app's scene that is live, or null when it is one of the user's own. */
  scene: SceneId | null;
  cameras: { id: string; name: string }[];
  /** player1 is on the left. */
  chosen: { table: string | null; caster1: string | null; caster2: string | null; player1: string | null; player2: string | null };
  /** Changes that OBS does not have yet, one line each. Empty = up to date. */
  unsent: string[];
  /** On a Mac the first Browser source must be added by hand, because OBS crashes when a script does it. */
  needsBrowserSource: boolean;
  busy: boolean;
}

const isOf = <T extends object>(o: T, v: unknown): v is keyof T => typeof v === 'string' && Object.prototype.hasOwnProperty.call(o, v);
const isColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

/** `localUrl` only lets through files of this server. */
export function cleanBackground(v: any, localUrl: (u: unknown) => string | null): Background | null {
  switch (v?.kind) {
    case 'theme': case 'transparent': return { kind: v.kind };
    case 'solid': return isColor(v.color) ? { kind: 'solid', color: v.color } : null;
    case 'gradient': return isColor(v.from) && isColor(v.to) ? { kind: 'gradient', from: v.from, to: v.to } : null;
    case 'picture': {
      const url = localUrl(v.url);
      return url && Number.isInteger(v.dark) && v.dark >= 0 && v.dark <= 90 ? { kind: 'picture', url, dark: v.dark } : null;
    }
    default: return null;
  }
}

/** Returns the same object if the action is invalid or changes nothing. */
export function reduceScenes(s: Scenes, a: SceneAction, localUrl: (u: unknown) => string | null): Scenes {
  switch (a.type) {
    case 'pickLayout': return isOf(LAYOUTS, a.layout) && a.layout !== s.nextLayout ? { ...s, nextLayout: a.layout } : s;
    case 'applyLayout': {
      const layout = isOf(LAYOUTS, a.layout) ? a.layout : s.nextLayout;
      const casterCameras = a.casterCameras === 1 || a.casterCameras === 2 ? a.casterCameras : s.casterCameras;
      return layout === s.layout && casterCameras === s.casterCameras ? s : { ...s, layout, casterCameras };
    }
    case 'show': return isOf(s.show, a.part) && typeof a.on === 'boolean' && s.show[a.part] !== a.on ? { ...s, show: { ...s.show, [a.part]: a.on } } : s;
    case 'caster': {
      if ((a.index !== 0 && a.index !== 1) || (a.field !== 'name' && a.field !== 'handle') || typeof a.value !== 'string') return s;
      const next = { ...s.casters[a.index], [a.field]: a.value.slice(0, 40) };
      return { ...s, casters: a.index === 0 ? [next, s.casters[1]] : [s.casters[0], next] };
    }
    case 'casterCameras': return (a.count === 1 || a.count === 2) && a.count !== s.casterCameras ? { ...s, casterCameras: a.count } : s;
    case 'background': {
      if (a.scene !== 'all' && !isOf(SCENES, a.scene)) return s;
      if (a.background === null) {
        if (a.scene === 'all' || !s.backgrounds[a.scene]) return s;
        const { [a.scene]: _, ...rest } = s.backgrounds;
        return { ...s, backgrounds: rest as Scenes['backgrounds'] };
      }
      const background = cleanBackground(a.background, localUrl);
      return background ? { ...s, backgrounds: { ...s.backgrounds, [a.scene]: background } } : s;
    }
    default: return s;
  }
}

export function restoreScenes(saved: any, localUrl: (u: unknown) => string | null): Scenes {
  const base = newScenes();
  const layout = isOf(LAYOUTS, saved?.layout) ? saved.layout : base.layout;
  const caster = (i: 0 | 1): Caster => {
    const text = (v: unknown) => (typeof v === 'string' ? v.slice(0, 40) : '');
    return { name: text(saved?.casters?.[i]?.name), handle: text(saved?.casters?.[i]?.handle) };
  };
  const backgrounds: Scenes['backgrounds'] = { all: cleanBackground(saved?.backgrounds?.all, localUrl) ?? base.backgrounds.all };
  for (const id of SCENE_IDS) { const b = cleanBackground(saved?.backgrounds?.[id], localUrl); if (b) backgrounds[id] = b; }
  return {
    layout, nextLayout: isOf(LAYOUTS, saved?.nextLayout) ? saved.nextLayout : layout,
    show: Object.fromEntries(Object.keys(base.show).map((k) => [k, saved?.show?.[k] !== false])) as unknown as Show,
    casters: [caster(0), caster(1)], casterCameras: saved?.casterCameras === 2 ? 2 : 1, backgrounds,
  };
}
