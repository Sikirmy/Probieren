import './hud/hud.css';
import { GAME_TITLE, HOLES } from '@krawall/shared';
import { installFullscreen } from './fullscreen';
import { readTrip } from './fair/golf';
import { Game } from './game/Game';
import { initPhysics } from './sim/physics';

async function boot(): Promise<void> {
  document.title = GAME_TITLE;
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const hudRoot = document.getElementById('hud') as HTMLElement;

  await initPhysics();
  const game = new Game(canvas, hudRoot);
  installFullscreen(document.body);

  // Dev-Hilfen: ?hole=<id> beginnt den Kurs mit diesem Loch, ?solo startet sofort mit einem Tastatur-Spieler,
  // ?botviews gibt auch Bots eine Kachel.
  const params = new URLSearchParams(location.search);
  const requested = params.get('hole');
  game.introEnabled = !params.has('nointro');
  if (params.has('turnier')) game.tour = readTrip();
  game.boot(requested && HOLES.has(requested) ? requested : null, params.has('solo'), params.has('botviews'));

  // Für die Konsole und den End-to-End-Test: in der Entwicklung immer, sonst mit ?debug.
  if (import.meta.env.DEV || params.has('debug')) (window as unknown as { game: Game }).game = game;
}

boot().catch((error) => {
  console.error(error);
  document.body.insertAdjacentHTML(
    'beforeend',
    `<pre style="position:fixed;inset:20px;color:#fff;background:#b00020;padding:16px;border-radius:12px;white-space:pre-wrap">Start fehlgeschlagen:\n${String(error?.stack ?? error)}</pre>`,
  );
});
