import { Credit } from './Credit.tsx';
import { GAMES, GAME_IDS } from '../../shared/game.ts';

export function Home() {
  return (
    <main className="home">
      <h1>Stream table</h1>
      <p>Pilih permainan untuk membuka penghitung skor.</p>
      <nav>{GAME_IDS.map((g) => <a key={g} data-game={g} href={`/score/${g}`}>{GAMES[g].label}</a>)}</nav>
      <p className="home-links"><a href="/control">Halaman operator</a> <a href="/overlay">Overlay OBS</a></p>
      <Credit />
    </main>
  );
}
