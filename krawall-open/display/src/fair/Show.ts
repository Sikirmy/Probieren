// Was man sieht: wählt die Ansicht zum Zustand, zeichnet sie und hält die Tafeln darüber aktuell.
// Hauptbildschirm und Bildschirme zu Hause benutzen genau denselben Code.

import type { FairFx, FairState, MiniId } from '@krawall/shared';
import { Sound } from '../audio/Sound';
import { Panels } from './Panels';
import type { PanelActions } from './Panels';
import { playFx, playState } from './sounds';
import { cheer } from './stage/crowd';
import { Stage } from './stage/Stage';
import { VIEWS } from './views';
import { PlatzView } from './views/PlatzView';
import type { View } from './views/View';

const MODELS = ['szene', 'requisiten', 'fern', 'kart_leicht', 'lotte_leicht', 'bruno_leicht', 'kofi_leicht', 'gerda_leicht'];

export class Show {
  readonly stage: Stage;
  readonly sound = new Sound();
  readonly panels: Panels;
  private platz: PlatzView | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private view: View<any> | null = null;
  private key = '';
  private time = 0;
  private readonly hud = document.getElementById('spiel') as HTMLElement;

  constructor(
    /** Welche Leute sitzen vor diesem Bildschirm? */
    private readonly me: () => string,
    actions: PanelActions,
  ) {
    this.stage = new Stage(document.getElementById('buehne') as HTMLCanvasElement);
    this.panels = new Panels(document.getElementById('tafel') as HTMLElement, document.getElementById('rufe') as HTMLElement, actions);
    const wake = () => this.sound.unlock();
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
  }

  async load(progress: (part: number) => void): Promise<void> {
    let n = 0;
    await Promise.all([
      ...MODELS.map((m) => this.stage.load(m).then(() => progress(++n / MODELS.length))),
      // Schriften vorab, sonst stehen auf den gemalten Schildern Ersatzbuchstaben.
      document.fonts.load('40px Chango'),
      document.fonts.load('800 40px "Nunito Variable"'),
    ]);
    this.platz = new PlatzView(this.stage);
    this.platz.first();
  }

  frame(s: FairState, fx: FairFx[], dt: number): void {
    if (!this.platz) return;
    this.time += dt;
    cheer.value = Math.max(0, cheer.value - dt * 0.45);
    const screen = this.me();
    const inGame = s.game !== null && s.g !== null && s.phase !== 'lobby' && s.phase !== 'wahl' && s.phase !== 'final';
    const key = inGame ? `${s.round}|${s.game}` : '';
    if (key !== this.key) {
      this.view?.dispose();
      this.view = null;
      this.key = key;
      this.platz.show(!inGame);
      if (inGame) {
        const local = s.players.filter((p) => !p.bot && p.screen === screen).map((p) => p.id);
        this.view = new VIEWS[s.game as MiniId]({ stage: this.stage, players: s.players, local, hud: this.hud });
      }
    }
    this.hud.hidden = !(s.phase === 'play' || s.phase === 'count' || s.phase === 'ende');
    if (this.view) this.view.update(s.g, fx, dt, this.time);
    else this.platz.update(s, dt, this.time);
    this.stage.fx.update(dt);
    this.stage.render((this.view ?? this.platz).tiles(), dt, this.time);
    this.panels.update(s, screen, fx);
    playFx(this.sound, fx);
    playState(this.sound, s);
  }
}
