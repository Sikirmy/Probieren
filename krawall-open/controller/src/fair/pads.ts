// Die Bedienflächen der Minispiele. Jede schickt dieselbe kleine Eingabe (`f.in`) und einzelne Ereignisse (`f.ev`).

import { FAIR_HELD } from '@krawall/shared';
import type { FairEventKind, FairFromPhone, FairPad, GameId } from '@krawall/shared';
import { buzz } from '../device';
import { yawRate } from '../gyro';
import { Joystick } from '../joystick';
import { JerkDetector, ShakeDetector, SwingDetector, motion, screenAngle, steerOf, toScreen } from './motion';
import type { Sample } from './motion';
import { el, text } from './ui';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Laufen über alle Spiele weiter: Der Hauptbildschirm verwirft kleinere Nummern als veraltet. */
let seq = 0;
const aim = { x: 0, y: 0 };

const WEAPONS = ['<path d="M3 21L11 13M14 3a7 7 0 1 0 .01 0z"/>', '<path d="M2 11h13v4H9l-1 5H5l1-5H2zM15 12h7v2h-7zM8 11l-2-6h9l-2 6z"/>', '<path d="M2 12h20v2.500H9L7 19H4l1-4.500H2zM8 7h8v3H8z"/>'];

export class GamePad {
  readonly root: HTMLElement;
  private readonly field: HTMLElement;
  private readonly big: HTMLElement;
  private readonly small: HTMLElement;
  private readonly pips: HTMLElement;
  private readonly timer: number;
  private stick: Joystick | null = null;
  private held = 0;
  private tx = 0;
  private ty = 0;
  private steer = 0;
  private lastSent = '';
  private lastAt = 0;
  /** Beim Tablett: So hält diese Person das Handy waagerecht. */
  private level: number | null = null;
  private signalAt = 0;
  private info: FairPad = { t: 'f.pad' };
  private readonly buttons = new Map<string, HTMLElement>();
  private art: HTMLElement | null = null;

  constructor(
    parent: HTMLElement,
    readonly game: GameId,
    private readonly send: (m: FairFromPhone) => void,
  ) {
    this.root = el('section', `pad ${game}`, parent);
    const head = el('header', 'pad-kopf', this.root);
    this.big = el('b', '', head);
    this.small = el('span', '', head);
    this.pips = el('div', 'pips', head);
    this.field = el('div', 'pad-feld', this.root);
    this.build();
    motion.onSample = (s) => this.sense(s);
    this.timer = window.setInterval(() => this.tick(), game === 'tomaten' ? 16 : 33);
  }

  dispose(): void {
    clearInterval(this.timer);
    motion.onSample = null;
    this.root.remove();
  }

  private event(e: FairEventKind, x?: number, v?: number, y?: number): void {
    this.send({ t: 'f.ev', e, x, v, y });
  }

  private addStick(flat = false): void {
    const zone = el('div', 'stick', this.field);
    this.stick = new Joystick(zone, flat);
  }

  /** Knopf: drücken = sofort, nicht erst beim Loslassen. */
  private button(cls: string, label: string, down: () => void, up?: () => void): HTMLElement {
    const b = el('div', `taste ${cls}`, this.field, label);
    b.setAttribute('role', 'button');
    b.setAttribute('aria-label', label);
    b.addEventListener('pointerdown', (e) => {
      b.setPointerCapture(e.pointerId);
      b.classList.add('druck');
      buzz('tap');
      down();
    });
    const end = () => {
      if (!b.classList.contains('druck')) return;
      b.classList.remove('druck');
      up?.();
    };
    b.addEventListener('pointerup', end);
    b.addEventListener('pointercancel', end);
    this.buttons.set(cls.split(' ')[0], b);
    return b;
  }

  private hold(cls: string, label: string, bit: number, also?: () => void): HTMLElement {
    return this.button(
      cls,
      label,
      () => {
        this.held |= bit;
        also?.();
      },
      () => (this.held &= ~bit),
    );
  }

  private build(): void {
    switch (this.game) {
      case 'sumo':
        this.addStick();
        this.button('a', 'Bauchstoss', () => (this.held |= FAIR_HELD.a), () => {
          this.held &= ~FAIR_HELD.a;
          this.event('a');
        });
        this.hold('b', 'Stemmen', FAIR_HELD.b);
        this.button('c', 'Sprung', () => this.event('c'));
        break;
      case 'kellner': {
        this.addStick();
        this.art = el('div', 'tablett', this.field);
        el('i', '', this.art);
        this.button('a', 'Dash', () => this.event('a'));
        break;
      }
      case 'torten':
        this.addStick();
        this.button('a', 'Werfen', () => (this.held |= FAIR_HELD.a), () => {
          this.held &= ~FAIR_HELD.a;
          this.event('a');
        });
        this.button('b', 'Fangen', () => this.event('dash'));
        this.button('c', 'Sprung', () => this.event('c'));
        break;
      case 'ball':
      case 'kartoffel':
        this.addStick();
        this.button('a', 'Dash', () => this.event('a'));
        this.button('c', 'Sprung', () => this.event('c'));
        break;
      case 'dach':
        this.addStick();
        this.button('a', 'Sprung', () => this.event('a'));
        this.button('b', 'Dash', () => this.event('dash'));
        break;
      case 'tennis':
        this.art = el('div', 'schwung', this.field, motion.live ? 'Schwing das Handy!' : 'Hier wischen!');
        this.swipe(this.art);
        this.addStick();
        break;
      case 'duell': {
        const b = this.button('a gross', 'Warte …', () => this.draw());
        this.art = b;
        break;
      }
      case 'rennen':
        this.art = el('div', 'lenkrad', this.field);
        el('i', '', this.art);
        this.addStick(true);
        this.hold('a', 'Driften', FAIR_HELD.a);
        this.hold('b', 'Bremse', FAIR_HELD.b);
        this.button('item', '', () => this.event('item'));
        break;
      case 'golf':
        el('p', 'golfweg', this.field, 'Ab auf den Golfplatz …');
        break;
      case 'tomaten':
        this.addStick();
        this.aim(el('div', 'zielen', this.field));
        // Geschossen wird von selbst. Der grosse Knopf zoomt, solange man ihn hält, und zielt beim Ziehen mit.
        this.aim(this.hold('a', 'Zoom', FAIR_HELD.b));
        this.button('c', 'Sprung', () => this.event('c'));
        this.hold('rutsch', 'Rutschen', FAIR_HELD.c);
        this.button('dash', 'Dash', () => this.event('dash'));
        this.button('item', '', () => this.event('item'));
        this.button('laden', 'Laden', () => this.event('b'));
        WEAPONS.forEach((d, i) => {
          this.button(`waffe${i} waffe`, ['Pfanne', 'Rattler', 'Gurkenrohr'][i], () => this.event('weapon', undefined, i)).innerHTML = `<svg viewBox="0 0 24 24">${d}</svg>`;
        });
        break;
    }
  }

  /** Wischen zum Zielen; auch auf dem Zoom-Knopf, damit man dabei nachführen kann. */
  private aim(zone: HTMLElement): void {
    let id = -1;
    let x = 0;
    let y = 0;
    zone.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      zone.setPointerCapture(id);
      x = e.clientX;
      y = e.clientY;
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      // Schnelle Wischer drehen überproportional weit.
      const dx = e.clientX - x;
      const dy = e.clientY - y;
      const k = 0.0062 * (1 + Math.min(1, Math.hypot(dx, dy) / 26));
      aim.x += dx * k;
      aim.y -= dy * k * 0.7;
      x = e.clientX;
      y = e.clientY;
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId === id) id = -1;
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  }

  private swipe(zone: HTMLElement): void {
    let id = -1;
    let x = 0;
    let y = 0;
    let at = 0;
    zone.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      zone.setPointerCapture(id);
      x = e.clientX;
      y = e.clientY;
      at = performance.now();
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      const dx = e.clientX - x;
      const dy = e.clientY - y;
      const way = Math.hypot(dx, dy);
      if (way < 34) return;
      id = -1;
      const speed = way / Math.max(16, performance.now() - at);
      this.swing(clamp((dx / way) * 1.15, -1, 1), clamp(speed / 2.2, 0.2, 1), clamp((-dy / way) * 1.15, -1, 1));
    });
    zone.addEventListener('pointerup', (e) => {
      // Nur getippt: gerader Schlag.
      if (e.pointerId === id) this.swing(0, 0.4);
      id = -1;
    });
  }

  private swing(x: number, v: number, y = 0): void {
    this.event('swing', x, v, y);
    buzz('tap');
    if (!this.art) return;
    this.art.style.setProperty('--x', String(x));
    this.art.classList.remove('los');
    void this.art.offsetWidth;
    this.art.classList.add('los');
  }

  private draw(): void {
    if (this.info.off) return;
    this.event('draw', undefined, this.signalAt ? (performance.now() - this.signalAt) / 1000 : undefined);
    this.signalAt = 0;
  }

  private readonly swings = new SwingDetector();
  private readonly push = new JerkDetector(12, 1e9, 0.7);
  private readonly pull = new JerkDetector(11, 280, 0.6);
  private readonly shake = new ShakeDetector();

  private sense(s: Sample): void {
    const up = toScreen(s.up, screenAngle());
    switch (this.game) {
      case 'sumo':
      case 'torten':
      case 'dach':
      case 'ball':
      case 'kartoffel':
        if (this.push.feed(s)) this.event('swing');
        break;
      case 'tennis': {
        const w = this.swings.feed(s);
        if (w) this.swing(w.x, w.v);
        break;
      }
      case 'duell':
        if (this.pull.feed(s)) this.draw();
        break;
      case 'rennen':
        this.steer += (steerOf(up) - this.steer) * Math.min(1, s.dt * 18);
        if (this.shake.feed(s)) this.event('item');
        break;
      case 'kellner': {
        const g = Math.hypot(up.x, up.y, up.z) || 1;
        this.level ??= clamp(up.y / g, -0.2, 0.75);
        const dead = (v: number) => Math.sign(v) * Math.max(0, Math.abs(v) - 0.05);
        this.tx = clamp(dead(-up.x / g) / 0.42, -1, 1);
        this.ty = clamp(dead(-(up.y / g - this.level)) / 0.42, -1, 1);
        break;
      }
      case 'tomaten': {
        aim.x -= yawRate({ alpha: s.rot.x, beta: s.rot.y, gamma: s.rot.z }, s.up) * s.dt * 1.1;
        const pitch = toScreen(s.rot, screenAngle()).x;
        if (Math.abs(pitch) > 2) aim.y += ((pitch * Math.PI) / 180) * s.dt * 0.9;
        if (this.shake.feed(s)) this.event('shake');
        break;
      }
    }
  }

  private tick(): void {
    let h = this.held;
    let mx = this.stick?.x ?? 0;
    const my = this.stick?.y ?? 0;
    if (this.game === 'rennen') {
      // Der Daumen links geht immer vor; sonst zählt die Drehung des Handys.
      if (!this.stick?.touched && motion.live) mx = this.steer;
      this.art?.style.setProperty('--dreh', `${mx * 70}deg`);
    }
    if (motion.live) h |= FAIR_HELD.sensor;
    if (this.game === 'kellner' && this.art) {
      this.art.style.setProperty('--x', String(this.tx));
      this.art.style.setProperty('--y', String(-this.ty));
    }
    const r = (v: number) => Math.round(v * 1000) / 1000;
    const body = { mx: r(mx), my: r(my), ax: r(aim.x), ay: r(aim.y), tx: r(this.tx), ty: r(this.ty), h };
    const key = JSON.stringify(body);
    const now = performance.now();
    // Unverändert: nur ab und zu wiederholen, falls ein Paket verloren ging.
    if (key === this.lastSent && now - this.lastAt < 200) return;
    this.lastSent = key;
    this.lastAt = now;
    this.send({ t: 'f.in', s: ++seq, ...body });
  }

  /** Das Signal zum Ziehen; ab hier misst das Handy die Zeit selbst – die Leitung zählt nicht mit. */
  signal(): void {
    this.signalAt = performance.now();
    this.root.classList.add('los');
    if (this.art) this.art.textContent = 'ZIEH!';
  }

  update(p: FairPad): void {
    this.info = p;
    text(this.big, p.big ?? '');
    text(this.small, p.small ?? '');
    this.root.classList.toggle('raus', p.off === true);
    this.root.dataset.mode = p.mode ?? '';
    if (this.game === 'kartoffel') text(this.buttons.get('a')!, p.mode === 'rand' ? 'Knödel!' : 'Dash');
    const max = p.pipsMax ?? 0;
    if (this.pips.childElementCount !== max) {
      this.pips.textContent = '';
      for (let i = 0; i < max; i++) el('i', '', this.pips);
    }
    [...this.pips.children].forEach((n, i) => n.classList.toggle('voll', i < (p.pips ?? 0)));
    this.buttons.get('a')?.style.setProperty('--voll', String(p.a ?? 1));
    this.buttons.get('b')?.style.setProperty('--voll', String(p.b ?? 1));
    if (this.game === 'tomaten') {
      // Die Pfanne kann nicht zoomen.
      this.buttons.get('a')?.style.setProperty('--voll', p.zoom ? '1' : '0');
      this.buttons.get('dash')?.style.setProperty('--voll', String(p.dash ?? 1));
      this.buttons.get('item')?.style.setProperty('--voll', String(p.b ?? 1));
      WEAPONS.forEach((_, i) => this.buttons.get(`waffe${i}`)?.classList.toggle('an', p.weapon === i));
    }
    if (this.game === 'tennis') {
      this.root.classList.toggle('dran', p.a === 1);
      this.root.classList.toggle('jetzt', p.small === 'JETZT!');
    }
    if (this.game === 'duell' && this.art) {
      // Direkt nach dem Signal kann noch eine ältere Anzeige eintreffen.
      if (p.big !== 'ZIEHT!' && performance.now() - this.signalAt > 300) {
        this.root.classList.remove('los');
        this.signalAt = p.a ? this.signalAt : 0;
        text(this.art, p.a ? 'Warte …' : (p.big ?? ''));
      }
    }
    const item = this.buttons.get('item');
    if (item) {
      text(item, p.item ?? 'Kein Paket');
      item.classList.toggle('leer', !p.item);
    }
  }
}
