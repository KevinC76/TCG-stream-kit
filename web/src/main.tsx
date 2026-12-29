import { createRoot } from 'react-dom/client';
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import './styles/base.css';
import './styles/home.css';
import './styles/score.css';
import './styles/control.css';
import './styles/overlay.css';
import './styles/waiting.css';
import './styles/timer.css';
import './styles/keypad.css';
import { isGame } from '../../shared/game.ts';
import { Overlay } from './Overlay.tsx';
import { Waiting } from './Waiting.tsx';
import { Score } from './Score.tsx';
import { Control } from './Control.tsx';
import { Home } from './Home.tsx';

function Page() {
  const [page, arg] = location.pathname.split('/').filter(Boolean);
  if (page === 'overlay') return <Overlay show={arg === 'spotlight' || arg === 'scoreboard' ? arg : 'all'} />;
  if (page === 'waiting') return <Waiting />;
  if (page === 'control') return <Control />;
  if (page === 'score' && isGame(arg)) return <Score game={arg} />;
  return <Home />;
}

const page = location.pathname.split('/')[1];
document.documentElement.dataset.page = page || 'home';
document.title = { overlay: 'Overlay', waiting: 'Waiting screen', control: 'Operator', score: 'Score' }[page] ?? 'Stream Overlay';
createRoot(document.getElementById('root')!).render(<Page />);
