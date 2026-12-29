import { useEffect, useRef, useState, type ReactNode } from 'react';
import { GAMES, table, type MatchState } from '../../../shared/game.ts';
import { LAYOUTS, SCENES, SCENE_IDS, allowsLayout, layoutFor, playerCamera, tableCamera, type Background, type Caster, type Layout, type ObsStatus, type SceneId, type Show } from '../../../shared/scenes.ts';
import { Backdrop } from '../Background.tsx';
import { fitPicture } from '../logo.ts';
import { getObs, saveCameras, sendToObs, showScene, upload } from '../useMatch.ts';
import { Field, type Match } from './fields.tsx';

/** Stands in for the server's answer when it cannot be reached. */
const noObs = (problem: string, seq: number): ObsStatus => ({ seq, connected: false, problem, scene: null, cameras: [], chosen: { table: null, caster1: null, caster2: null, player1: null, player2: null }, unsent: [], needsBrowserSource: false, busy: false });

export const checkObs = (m: Match) => getObs().then((r) => m.setObs(r as ObsStatus), (err) => m.setObs(noObs((err as Error).message, m.obs?.seq ?? 0)));

/** What viewers see. The waiting screen can also cover the match scene. */
export const liveScene = (m: Match, s: MatchState) => (m.obs?.scene === 'match' && s.waiting.on ? 'waiting' : m.obs?.scene ?? null);

export function LiveNow({ m, s }: { m: Match; s: MatchState }) {
  const { obs } = m;
  if (!obs) return <span className="live none">Checking OBS…</span>;
  if (!obs.connected) return <span className="live none">OBS not connected</span>;
  if (obs.needsBrowserSource) return <span className="live none">OBS: one step left</span>;
  const live = liveScene(m, s);
  return <span className="live">On stream: {live ? SCENES[live].label : 'your own scene'}</span>;
}

export const isReady = (obs: ObsStatus | null): obs is ObsStatus => !!obs?.connected && !obs.needsBrowserSource;

export async function putOnStream(m: Match, s: MatchState, scene: SceneId) {
  const r = await showScene(scene);
  if ('connected' in r) m.setObs(r);
  // Otherwise the waiting screen would still cover the match.
  if (scene === 'match' && s.waiting.on) m.act({ type: 'waiting', on: false });
}

/** Puts a scene on stream from its own view, or goes back to the match. */
export function SceneButton({ m, s, scene, label, onError }: { m: Match; s: MatchState; scene: SceneId; label: string; onError: (text: string) => void }) {
  if (!isReady(m.obs)) return null;
  const on = liveScene(m, s) === scene;
  return <button className={`btn ${on ? '' : 'primary'}`} onClick={() => { onError(''); putOnStream(m, s, on ? 'match' : scene).catch((err: Error) => onError(err.message)); }}>{on ? 'Back to the match' : label}</button>;
}

function ScenesPanel({ m, s }: { m: Match; s: MatchState }) {
  const [error, setError] = useState('');
  const live = isReady(m.obs) ? liveScene(m, s) : null;
  const { board, format } = table(s);
  const about: Record<SceneId, string> = {
    match: format.team || board.players === 2 ? 'Table and scores' : board.players === 3 ? 'Three players' : 'Four players',
    caster: s.scenes.casterCameras === 2 ? 'Two cameras' : 'One camera',
    waiting: s.waiting.title,
    metagame: s.metagame ? `${s.metagame.total} ${s.metagame.total === 1 ? 'player' : 'players'}` : 'No decks yet',
    bracket: s.bracket ? `${s.bracket.entrants.length} players` : 'No players yet',
  };
  const show = (scene: SceneId) => { setError(''); putOnStream(m, s, scene).catch((err: Error) => setError(err.message)); };
  return (
    <section className="panel">
      <h2>Scenes</h2>
      <p className="lead">Press one to put it on stream.</p>
      <div className="scenes" role="group" aria-label="Scenes">
        {SCENE_IDS.map((id) => <button key={id} className="btn" aria-pressed={id === live} disabled={!isReady(m.obs) || (id !== live && ((id === 'metagame' && !s.metagame) || (id === 'bracket' && !s.bracket)))} onClick={() => show(id)}>{SCENES[id].label}<small>{id === live ? 'On stream now' : about[id]}</small></button>)}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

const MINI: Record<Layout, ReactNode> = {
  right: <><i style={{ inset: '0 25% 25% 0' }} /><i className="p" style={{ left: '79%', top: '4%', width: '17%', height: '48%' }} /><i className="a" style={{ left: 0, bottom: 0, width: '32%', height: '10%' }} /><i className="a" style={{ left: '43%', bottom: 0, width: '32%', height: '10%' }} /></>,
  full: <><i style={{ inset: 0 }} /><i className="a" style={{ inset: '91% 0 0' }} /></>,
  sides: <><i style={{ inset: '16.7% 16.7%' }} /><i className="a" style={{ inset: '0 84% 0 0' }} /><i className="a" style={{ inset: '0 0 0 84%' }} /></>,
  faces: <><i style={{ inset: '16.7% 16.7%' }} /><i style={{ inset: '0 84% 54% 0' }} /><i style={{ inset: '0 0 54% 84%' }} /><i className="a" style={{ inset: '46% 84% 0 0' }} /><i className="a" style={{ inset: '46% 0 0 84%' }} /></>,
};
const PARTS: [keyof Show, string][] = [['card', 'Card'], ['logos', 'Logos'], ['roundWins', 'Round wins'], ['eventName', 'Event name']];

function Option({ group, on, off, onPick, children }: { group: string; on: boolean; off?: boolean; onPick: () => void; children: ReactNode }) {
  return <label className={`${on ? 'on' : ''} ${off ? 'off' : ''}`}><input className="sr" type="radio" name={group} checked={on} disabled={off} onChange={onPick} />{children}</label>;
}

function LayoutPanel({ m, s }: { m: Match; s: MatchState }) {
  const { sides } = table(s);
  const { layout, nextLayout, show } = s.scenes;
  const picked = layoutFor(nextLayout, sides);
  const offline = m.obs !== null && !m.obs.connected;
  const cam = tableCamera(nextLayout, sides, show);
  return (
    <section className="panel">
      <h2>Match layout</h2>
      <div className="picks" role="radiogroup" aria-label="Match layout">
        {(Object.keys(LAYOUTS) as Layout[]).map((id) => {
          const allowed = allowsLayout(id, sides);
          return <Option key={id} group="layout" on={id === picked} off={!allowed} onPick={() => m.act({ type: 'pickLayout', layout: id })}><span className="mini">{MINI[id]}</span>{LAYOUTS[id].label}<small>{allowed ? LAYOUTS[id].hint : 'Only for two players or two teams'}</small></Option>;
        })}
      </div>
      {!allowsLayout(layout, sides) && <p className="note warn" role="status">{LAYOUTS[layout].label} has no room for {sides} players, so the stream shows <b>{LAYOUTS[layoutFor(layout, sides)].label}</b>.</p>}
      {offline ? (
        <div className="note">
          <p>Without OBS connected, place the table camera by hand: x {cam.x}, y {cam.y}, {cam.width} × {cam.height}.{picked === 'faces' && ([0, 1] as const).map((i) => { const c = playerCamera(i); return ` Player ${i + 1}: x ${c.x}, y ${c.y}, ${c.width} × ${c.height}.`; })}</p>
          {nextLayout !== layout && <button className="btn" onClick={() => m.act({ type: 'applyLayout' })}>Use it without OBS</button>}
        </div>
      ) : <p className="hint">The layout moves the camera, so it needs <b>Send to OBS</b>.</p>}
      <h3>Show on stream</h3>
      <div className="toggles">
        <label className="switch"><span>Timer</span><input type="checkbox" role="switch" checked={s.timer.enabled} onChange={(e) => m.act({ type: 'timer', op: e.target.checked ? 'on' : 'off' })} /></label>
        {PARTS.map(([part, label]) => <label key={part} className="switch"><span>{label}</span><input type="checkbox" role="switch" checked={show[part]} onChange={(e) => m.act({ type: 'show', part, on: e.target.checked })} /></label>)}
      </div>
    </section>
  );
}

function CastersPanel({ m, s }: { m: Match; s: MatchState }) {
  const save = (index: 0 | 1, field: keyof Caster) => (value: string) => m.act({ type: 'caster', index, field, value });
  return (
    <section className="panel">
      <h2>Casters</h2>
      <p className="lead">Changes show at once. An empty name shows no name plate.</p>
      <div className="casters">
        {([0, 1] as const).flatMap((i) => [
          <Field key={`n${i}`} label={`Caster ${i + 1} name`} value={s.scenes.casters[i].name} onSave={save(i, 'name')} />,
          <Field key={`h${i}`} label={`Caster ${i + 1} social handle (optional)`} value={s.scenes.casters[i].handle} onSave={save(i, 'handle')} />,
        ])}
      </div>
      {m.obs && !m.obs.connected ? (
        <label className="field"><span>Cameras in the caster scene</span>
          <select value={s.scenes.casterCameras} onChange={(e) => m.act({ type: 'casterCameras', count: Number(e.target.value) as 1 | 2 })}><option value={1}>One large camera</option><option value={2}>Two cameras</option></select>
        </label>
      ) : <p className="hint">With <b>Caster camera 2</b> on None, the scene shows one large camera.</p>}
    </section>
  );
}

const CAMERAS = [['table', 'Table camera'], ['caster1', 'Caster camera 1'], ['caster2', 'Caster camera 2'], ['player1', 'Player camera, left'], ['player2', 'Player camera, right']] as const;

function ObsPanel({ m, s }: { m: Match; s: MatchState }) {
  const { obs } = m;
  const [working, setWorking] = useState<'' | 'check' | 'send'>('');
  const [error, setError] = useState('');
  const [sentAt, setSentAt] = useState('');
  const [moved, setMoved] = useState<string[]>([]);
  if (!obs) return <section className="panel"><h2>OBS</h2><p className="lead" role="status">Checking OBS…</p></section>;
  const sending = working === 'send' || obs.busy;
  const ready = isReady(obs) && !sending;
  const faces = s.scenes.nextLayout === 'faces';
  const check = async () => { setError(''); setWorking('check'); await checkObs(m); setWorking(''); };
  const send = async (how: 'ask' | 'keep' | 'replace') => {
    setMoved([]); setError(''); setWorking('send');
    try {
      const r = await sendToObs(how);
      if ('moved' in r) return setMoved(r.moved);
      m.setObs(r);
      if (r.needsBrowserSource) return setError(!obs.needsBrowserSource ? '' : 'OBS does not have the Browser source yet. Check the name: TCG Overlay.');
      setSentAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    } catch (err) { setError((err as Error).message); } finally { setWorking(''); }
  };
  const choose = async (key: (typeof CAMERAS)[number][0], id: string) => {
    const chosen = { ...obs.chosen, [key]: id || null };
    setError('');
    m.setObs({ ...obs, chosen });
    try { const r = await saveCameras(chosen); if ('connected' in r) m.setObs(r); } catch (err) { await checkObs(m); setError((err as Error).message); }
  };
  return (
    <section className="panel">
      <h2>OBS</h2>
      <p className={`obs ${obs.connected ? '' : 'off'}`} role="status"><b>{obs.connected ? 'OBS is connected' : 'OBS is not connected'}</b></p>
      {!obs.connected && (
        <div className="note bad">
          {obs.problem && <p>{obs.problem}</p>}
          <ol><li>Open OBS on the laptop that runs the scoreboard.</li><li>Open <b>Tools &gt; WebSocket Server Settings</b>.</li><li>Check <b>Enable WebSocket server</b>, then click <b>OK</b>.</li></ol>
          <button className="btn" disabled={working !== ''} onClick={check}>{working === 'check' ? 'Checking…' : 'Try again'}</button>
        </div>
      )}
      {obs.connected && obs.needsBrowserSource && (
        <div className="note warn">
          <p><b>One step by hand, only the first time on a Mac</b></p>
          <ol><li>In OBS, open the scene <b>TCG Match</b>.</li><li>Under <b>Sources</b>, click <b>+</b> and choose <b>Browser</b>.</li><li>Name it <b>TCG Overlay</b>, then click <b>OK</b> twice.</li></ol>
          <button className="btn" disabled={sending} onClick={() => send('ask')}>I added it</button>
        </div>
      )}
      {CAMERAS.filter(([key]) => faces || !key.startsWith('player')).map(([key, label]) => {
        const id = obs.chosen[key];
        return (
          <label key={key} className="field"><span>{label}</span>
            <select value={id ?? ''} disabled={!obs.connected || sending} onChange={(e) => choose(key, e.target.value)}>
              {(key !== 'table' || !id) && <option value="">None</option>}
              {id && !obs.cameras.some((c) => c.id === id) && <option value={id}>Chosen camera, not found now</option>}
              {obs.cameras.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        );
      })}
      {faces && obs.connected && !(obs.chosen.player1 && obs.chosen.player2) && <p className="hint">A player without a camera has an empty space in the panel.</p>}
      {obs.connected && !obs.cameras.length && <p className="hint">The cameras appear here after the first <b>Send to OBS</b>.</p>}
      <div className="send">
        {!sending && isReady(obs) && obs.unsent.length > 0
          ? <div className="note warn" role="status"><b>Not sent yet</b>{obs.unsent.map((u) => <p key={u}>{u}</p>)}</div>
          : <p className="lead" role="status">{!obs.connected ? 'Connect OBS first.' : obs.needsBrowserSource ? 'Finish the step above first.' : sending ? 'Building the scenes. This takes a few seconds.' : `OBS has the newest version.${sentAt && ` Last sent at ${sentAt}.`}`}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary" disabled={!ready} onClick={() => send('ask')}>{sending ? 'Sending…' : 'Send to OBS'}</button>
        <p className="hint">Only scenes that start with “TCG” are changed. The stream is never started or stopped.</p>
      </div>
      <Moved items={moved} onPick={send} onClose={() => setMoved([])} />
    </section>
  );
}

function Moved({ items, onPick, onClose }: { items: string[]; onPick: (how: 'keep' | 'replace') => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const open = items.length > 0;
  useEffect(() => { if (open) { ref.current?.showModal(); keep.current?.focus(); } else ref.current?.close(); }, [open]);
  return (
    <dialog ref={ref} className="confirm" onClose={onClose} aria-labelledby="moved-title" aria-describedby="moved-text">
      <h2 id="moved-title">You moved things in OBS</h2>
      <div id="moved-text"><p>These are not where the app put them:</p><ul>{items.map((i) => <li key={i}>{i}</li>)}</ul></div>
      <div className="row">
        <button ref={keep} className="btn primary" onClick={() => onPick('keep')}>Keep my position</button>
        <button className="btn" onClick={() => onPick('replace')}>Use the layout</button>
        <button className="btn" onClick={onClose}>Cancel</button>
      </div>
    </dialog>
  );
}

/** Saves when the picker closes or the slider is let go, so Undo gets one step and not a hundred. */
function LateInput({ label, value, onSave, ...input }: { label: (v: string) => string; value: string; onSave: (v: string) => void; type: 'color' | 'range'; min?: number; max?: number; step?: number }) {
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  const save = useRef(onSave);
  save.current = onSave;
  useEffect(() => setDraft(value), [value]);
  // React's onChange fires on every movement; the browser's own change event does not.
  useEffect(() => { const el = ref.current!; const f = () => save.current(el.value); el.addEventListener('change', f); return () => el.removeEventListener('change', f); }, []);
  return <label className="field"><span>{label(draft)}</span><input ref={ref} {...input} value={draft} onChange={(e) => setDraft(e.target.value)} /></label>;
}

type Kind = Background['kind'];
const KINDS: Kind[] = ['theme', 'solid', 'gradient', 'picture', 'transparent'];

function BackgroundPanel({ m, s }: { m: Match; s: MatchState }) {
  const { backgrounds } = s.scenes;
  const [scene, setScene] = useState<SceneId | 'all'>('all');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const own = backgrounds[scene];
  const now = own ?? backgrounds.all;
  // Going back to a kind brings back the colours or the picture it had.
  const last = useRef<{ [K in Kind]?: Extract<Background, { kind: K }> }>({});
  for (const b of [...Object.values(backgrounds), now]) (last.current as Record<Kind, Background>)[b.kind] = b;
  const looks: { [K in Kind]: Extract<Background, { kind: K }> | null } = {
    theme: { kind: 'theme' }, transparent: { kind: 'transparent' },
    solid: last.current.solid ?? { kind: 'solid', color: '#1b3a4b' },
    gradient: last.current.gradient ?? { kind: 'gradient', from: '#35506b', to: '#14171c' },
    picture: last.current.picture ?? null,
  };
  const labels: Record<Kind, string> = { theme: GAMES[s.game].label, solid: 'One colour', gradient: 'Gradient', picture: 'Your picture', transparent: 'Transparent' };
  const use = (background: Background) => { setAsking(false); m.act({ type: 'background', scene, background }); };
  const kind = asking ? 'picture' : now.kind;
  const send = async (file?: File) => {
    if (!file) return;
    setBusy(true); setError('');
    try { const { url } = await upload({ kind: 'background' }, await fitPicture(file)); use({ kind: 'picture', url, dark: looks.picture?.dark ?? 55 }); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  const picks = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = picks.current!;
    const watch = new ResizeObserver(() => el.style.setProperty('--k', String(el.querySelector('.mini')!.clientWidth / 1920)));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const others = SCENE_IDS.filter((id) => backgrounds[id]).map((id) => SCENES[id].label);
  return (
    <section className="panel">
      <h2>Background</h2>
      <p className="lead">Behind the camera. Changes show at once.</p>
      <label className="field"><span>Use for</span>
        <select value={scene} onChange={(e) => { setAsking(false); setError(''); setScene(e.target.value as SceneId | 'all'); }}><option value="all">All scenes</option>{SCENE_IDS.map((id) => <option key={id} value={id}>{SCENES[id].label}</option>)}</select>
      </label>
      {scene === 'all' ? others.length > 0 && <p className="hint">With a background of its own: {others.join(', ')}.</p>
        : own ? <button className="btn" onClick={() => { setAsking(false); m.act({ type: 'background', scene, background: null }); }}>Use the background for all scenes</button>
        : <p className="hint">This scene uses the background for all scenes. Pick one to give it its own.</p>}
      <div ref={picks} className="picks" role="radiogroup" aria-label="Background">
        {KINDS.map((id) => {
          const look = looks[id];
          return <Option key={id} group="background" on={id === kind} onPick={() => (look ? use(look) : setAsking(true))}><span className={`mini ${id === 'transparent' ? 'empty' : ''}`}>{look && <Backdrop background={look} game={s.game} />}</span>{labels[id]}</Option>;
        })}
      </div>
      {kind === 'solid' && looks.solid && <LateInput key={scene} type="color" label={() => 'Colour'} value={looks.solid.color} onSave={(color) => use({ kind: 'solid', color })} />}
      {kind === 'gradient' && looks.gradient && (
        <div className="casters" key={scene}>
          <LateInput type="color" label={() => 'Top left colour'} value={looks.gradient.from} onSave={(from) => use({ ...looks.gradient!, from })} />
          <LateInput type="color" label={() => 'Bottom right colour'} value={looks.gradient.to} onSave={(to) => use({ ...looks.gradient!, to })} />
        </div>
      )}
      {kind === 'picture' && (
        <>
          {asking && <p className="lead">The stream does not change until you choose a picture.</p>}
          <label className={`btn pick ${busy ? 'off' : ''}`}>{busy ? 'Working…' : asking ? 'Choose a picture' : 'Change picture'}<input type="file" disabled={busy} accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void send(f); }} /></label>
          {!asking && looks.picture && <LateInput key={scene} type="range" min={0} max={90} step={5} label={(v) => `Darkness: ${v}%`} value={String(looks.picture.dark)} onSave={(v) => use({ ...looks.picture!, dark: Number(v) })} />}
          <p className="hint">Text always has its own dark plate, so it stays readable on any picture.</p>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

export function StreamView({ m, s }: { m: Match; s: MatchState }) {
  return (
    <div className="cols">
      <div><ScenesPanel m={m} s={s} /><LayoutPanel m={m} s={s} /><CastersPanel m={m} s={s} /></div>
      <div><ObsPanel m={m} s={s} /><BackgroundPanel m={m} s={s} /></div>
    </div>
  );
}
