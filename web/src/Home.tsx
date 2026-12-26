import { Credit } from './Credit.tsx';
import { GAMES, GAME_IDS } from '../../shared/game.ts';

export function Home() {
  return (
    <main className="home">
      <h1>Stream table</h1>
      <p>Choose a game to open its score counter.</p>
      <nav>{GAME_IDS.map((g) => <a key={g} data-game={g} href={`/score/${g}`}>{GAMES[g].label}</a>)}</nav>
      <p className="home-links"><a href="/control">Operator page</a> <a href="/overlay">OBS overlay</a> <a href="/waiting">Waiting screen</a></p>
      <Credit />
    </main>
  );
}
