// Mitspielen ohne Handy: ein "Handy" aus Tasten. Praktisch zum Ausprobieren.
// WASD laufen, Leertaste = Aktion, Umschalt = zweite Aktion, E = Item. Beim Tomaten-Kommando wie am PC üblich: Maus zielt
// (Klick ins Bild) oder Pfeile, Maustaste oder Q hält den Zoom, geschossen wird von selbst, Leertaste springt, Umschalt dasht, C rutscht.
// Angeln: A/D zielt, Leertaste wirft und reisst an, W kurbelt. Tresor: A/D dreht. Beim Kritzelkampf malt der Zufall.

import { FAIR_HELD } from '@krawall/shared';
import type { FairEventKind, FairFromPhone, GameId } from '@krawall/shared';

export const KEY_PLAYER = 'tasten';

export class Keys {
  private readonly down = new Set<string>();
  private seq = 0;
  private ax = 0;
  private ay = 0;
  /** Wann kam das Signal beim Duell? */
  private signalAt = 0;

  constructor(private readonly send: (m: FairFromPhone) => void) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).tagName === 'INPUT') return;
      this.down.add(e.code);
      if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
      this.press(e.code);
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());
    const shooter = () => this.game === 'tomaten';
    window.addEventListener('mousedown', (e) => {
      if (!shooter()) return;
      if (document.pointerLockElement) this.down.add(`Maus${e.button}`);
      else if ((e.target as HTMLElement).tagName === 'CANVAS') void document.documentElement.requestPointerLock?.();
    });
    window.addEventListener('mouseup', (e) => this.down.delete(`Maus${e.button}`));
    window.addEventListener('contextmenu', (e) => shooter() && e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (!document.pointerLockElement) return;
      this.ax += e.movementX * 0.0024;
      this.ay -= e.movementY * 0.0021;
    });
  }

  private axis(a: string, b: string): number {
    return (this.down.has(b) ? 1 : 0) - (this.down.has(a) ? 1 : 0);
  }

  private event(e: FairEventKind, x?: number, v?: number): void {
    this.send({ t: 'f.ev', e, x, v });
  }

  private press(code: string): void {
    if (this.game === 'tomaten') {
      const e = ({ Space: 'c', ShiftLeft: 'dash', ShiftRight: 'dash', KeyE: 'item', KeyR: 'b', Tab: 'weapon' } as Record<string, FairEventKind>)[code];
      if (e) this.event(e);
      else if (/^Digit[123]$/.test(code)) this.event('weapon', undefined, Number(code[5]) - 1);
      return;
    }
    if (code === 'Space') {
      const x = this.axis('KeyA', 'KeyD') + this.axis('ArrowLeft', 'ArrowRight');
      if (this.game === 'tennis' || this.game === 'angeln') this.event('swing', Math.max(-1, Math.min(1, x)), 0.6);
      else if (this.game === 'duell') this.event('draw', undefined, this.signalAt ? (performance.now() - this.signalAt) / 1000 : undefined);
      // Beim Sumo lädt Halten den Stoss auf.
      else if (this.game !== 'sumo') this.event('a');
    } else if (code === 'KeyE') this.event('item');
    else if (code === 'KeyR') this.event('shake');
    else if (code === 'KeyC') this.event('c');
  }

  private game: GameId | null = null;

  signal(on: boolean): void {
    this.signalAt = on ? performance.now() : 0;
  }

  update(game: GameId | null, dt: number): void {
    if (this.game === 'tomaten' && game !== 'tomaten' && document.pointerLockElement) document.exitPointerLock();
    this.game = game;
    let mx = this.axis('KeyA', 'KeyD');
    let my = this.axis('KeyS', 'KeyW');
    if (game === 'tresor') this.ax += (this.axis('KeyA', 'KeyD') + this.axis('ArrowLeft', 'ArrowRight')) * 1.7 * dt;
    // Beim Angeln kurbelt man mit W oder Pfeil hoch.
    if (game === 'angeln' && (this.down.has('KeyW') || this.down.has('ArrowUp'))) this.ax += 12 * dt;
    if (game === 'tomaten') {
      this.ax += this.axis('ArrowLeft', 'ArrowRight') * 2.2 * dt;
      this.ay += this.axis('ArrowDown', 'ArrowUp') * 1.2 * dt;
    } else {
      mx += this.axis('ArrowLeft', 'ArrowRight');
      my += this.axis('ArrowDown', 'ArrowUp');
    }
    const l = Math.max(1, Math.hypot(mx, my));
    const on = (...codes: string[]) => codes.some((c) => this.down.has(c));
    const h = game === 'tomaten'
      ? (on('Maus0', 'Maus2', 'KeyQ') ? FAIR_HELD.b : 0) | (on('KeyC') ? FAIR_HELD.c : 0)
      : (this.down.has('Space') ? FAIR_HELD.a : 0) | (this.down.has('ShiftLeft') || this.down.has('ShiftRight') ? FAIR_HELD.b : 0);
    this.send({ t: 'f.in', s: ++this.seq, mx: mx / l, my: my / l, ax: this.ax, ay: this.ay, tx: 0, ty: 0, h });
  }
}
