// Die Bedienflächen der Minispiele. Jede schickt dieselbe kleine Eingabe (`f.in`) und einzelne Ereignisse (`f.ev`).

import { FAIR_HELD, FAIR_COLORS, INK, SKETCH, inkOf, packLines } from '@krawall/shared';
import type { FairEventKind, FairFromPhone, FairPad, GameId, Pt } from '@krawall/shared';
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
  /** Finger am Rad: Dann zählt die Drehung des Handys nicht. */
  private dialing = false;
  private notch = 0;
  private sheet: Sheet | null = null;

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

  /** Im Kreis streichen: Der überstrichene Winkel zählt (im Uhrzeigersinn positiv). */
  private dial(zone: HTMLElement): void {
    let id = -1;
    let last = 0;
    const angle = (e: PointerEvent) => {
      const b = zone.getBoundingClientRect();
      return Math.atan2(e.clientY - b.top - b.height / 2, e.clientX - b.left - b.width / 2);
    };
    zone.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      zone.setPointerCapture(id);
      last = angle(e);
      this.dialing = true;
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      const w = angle(e);
      const d = Math.atan2(Math.sin(w - last), Math.cos(w - last));
      last = w;
      aim.x += d;
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = -1;
      this.dialing = false;
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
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
      case 'kritzel':
        this.sheet = new Sheet(this.field, (d) => this.send({ t: 'f.ev', e: 'bild', d }), () => this.event('b'));
        this.addStick();
        this.button('a', 'Rammen', () => this.event('a'));
        break;
      case 'angeln': {
        this.art = el('div', 'schwung', this.field, '');
        this.swipe(this.art);
        const crank = el('div', 'kurbel', this.field);
        el('i', '', crank);
        this.dial(crank);
        this.addStick(true);
        break;
      }
      case 'tresor': {
        this.art = el('div', 'schloss', this.field);
        for (let i = 0; i < 24; i++) el('i', '', this.art).style.setProperty('--i', String(i));
        el('b', '', this.art);
        this.dial(this.art);
        this.button('b', 'Hatschi!', () => this.event('a'));
        break;
      }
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
      case 'kritzel':
        if (this.push.feed(s) && !this.info.mode?.startsWith('mal')) this.event('swing');
        break;
      case 'angeln': {
        // Nach dem Wurf schwingt der Arm zurück; das soll nicht als Anreissen zählen.
        const w = this.swings.feed(s);
        if (w && (this.info.mode === 'wurf' || this.info.mode === 'biss')) this.swing(0, w.v);
        break;
      }
      case 'tresor':
        // Drehung um die Achse aus dem Bildschirm heraus, im Uhrzeigersinn; Zittern zählt nicht.
        if (!this.dialing && Math.abs(s.rot.z) > 8) aim.x -= ((s.rot.z * Math.PI) / 180) * s.dt * 1.5;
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
    if (this.game === 'tresor' || this.game === 'angeln') {
      this.root.style.setProperty('--dreh', `${(aim.x * 180) / Math.PI}deg`);
      // Feine Rasten; je heisser, desto deutlicher.
      const n = Math.floor(aim.x / 0.3);
      if (n !== this.notch && (this.game === 'angeln' || (this.info.a ?? 0) > 0.4)) buzz('tap');
      this.notch = n;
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
    if (p.mode && this.root.dataset.mode !== p.mode) {
      this.root.dataset.mode = p.mode;
      if (p.mode === 'malen') this.sheet?.clear();
    }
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
    if (this.game === 'angeln' && this.art) {
      const how = motion.live ? 'Schwing' : 'Wisch';
      text(this.art, p.mode === 'biss' ? (motion.live ? 'HOCHREISSEN!' : 'WISCHEN!') : p.mode === 'wurf' ? `${how} zum Auswerfen` : 'Ruhig halten …');
      this.root.style.setProperty('--zug', String(p.a ?? 0));
    }
    if (this.game === 'tresor') {
      this.root.style.setProperty('--warm', String(p.a ?? 0));
      this.root.classList.toggle('hier', p.a === 1 && p.mode === 'dreht');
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

/** Zeichenblatt für den Kritzelkampf: malen, zurück, neu, fertig – mit begrenzter Tinte. */
class Sheet {
  private readonly canvas: HTMLCanvasElement;
  private readonly meter: HTMLElement;
  private lines: Pt[][] = [];

  constructor(parent: HTMLElement, private readonly changed: (d: string) => void, done: () => void) {
    const root = el('div', 'malfeld', parent);
    this.canvas = el('canvas', 'blatt', root);
    this.canvas.width = this.canvas.height = 640;
    const side = el('div', 'malknopf', root);
    this.meter = el('div', 'tinte', side);
    el('span', '', this.meter, 'Tinte');
    const add = (cls: string, label: string, f: () => void) => el('button', `knopf ${cls}`, side, label).addEventListener('click', f);
    add('zurueck', 'Zurück', () => {
      this.lines.pop();
      this.draw();
      this.changed(packLines(this.lines));
    });
    add('neu', 'Neu', () => {
      this.clear();
      this.changed('');
    });
    add('los', 'Fertig!', done);
    let id = -1;
    const at = (e: PointerEvent): Pt => {
      const b = this.canvas.getBoundingClientRect();
      return [clamp(((e.clientX - b.left) / b.width) * SKETCH, 0, SKETCH - 1), clamp(((e.clientY - b.top) / b.height) * SKETCH, 0, SKETCH - 1)];
    };
    this.canvas.addEventListener('pointerdown', (e) => {
      if (id >= 0 || this.left <= 2) return;
      id = e.pointerId;
      this.canvas.setPointerCapture(id);
      this.lines.push([at(e)]);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      const line = this.lines[this.lines.length - 1];
      const p = at(e);
      const q = line[line.length - 1];
      if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 2 || this.left <= 0) return;
      line.push(p);
      this.draw();
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = -1;
      const line = this.lines[this.lines.length - 1];
      // Nur getippt: ein kurzer Strich.
      if (line.length < 2) line.push([Math.min(SKETCH - 1, line[0][0] + 2), line[0][1]]);
      this.draw();
      this.changed(packLines(this.lines));
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
    this.draw();
  }

  private get left(): number {
    return INK - inkOf(this.lines);
  }

  clear(): void {
    this.lines = [];
    this.draw();
  }

  private draw(): void {
    const x = this.canvas.getContext('2d')!;
    const k = this.canvas.width / SKETCH;
    x.fillStyle = '#fffdf5';
    x.fillRect(0, 0, this.canvas.width, this.canvas.height);
    x.strokeStyle = '#d5e6f3';
    x.lineWidth = 2;
    for (let i = 8; i < SKETCH; i += 8) {
      x.beginPath();
      x.moveTo(i * k, 0);
      x.lineTo(i * k, this.canvas.height);
      x.moveTo(0, i * k);
      x.lineTo(this.canvas.width, i * k);
      x.stroke();
    }
    x.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--c').trim() || FAIR_COLORS[1].hex;
    x.lineWidth = 2.4 * k;
    x.lineCap = x.lineJoin = 'round';
    for (const l of this.lines) {
      x.beginPath();
      l.forEach(([px, py], i) => (i ? x.lineTo(px * k, py * k) : x.moveTo(px * k, py * k)));
      x.stroke();
    }
    this.meter.style.setProperty('--voll', String(clamp(this.left / INK, 0, 1)));
  }
}
