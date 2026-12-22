// Kritzelkampf: ein Zeichenblock auf dem Schreibtisch. Die gemalten Wesen stehen als dicke Tintenstriche mit
// Kulleraugen auf dem Papier, die Künstler schauen über die Tischkante zu.

import * as THREE from 'three';
import { FAIR_COLORS, boundsOf, closed, readLines, thin } from '@krawall/shared';
import type { FairFx, PlayerId, Pt } from '@krawall/shared';
import { DRAW, PAGE, RUBBER } from '../games/kritzel';
import type { Critter, SketchState } from '../games/kritzel';
import { Gauge, bake, box, painted, ring } from '../stage/build';
import { lens } from '../stage/Effects';
import { nameTag } from '../stage/Figure';
import type { Tile } from '../stage/Stage';
import { View, chip, damp, node, setText } from './View';
import type { ViewInit } from './View';

const TALL = 2.15;

interface Body {
  root: THREE.Group;
  skin: THREE.Group;
  bild: string;
  tag: THREE.Sprite;
  bar: Gauge;
  spot: THREE.Mesh;
  /** 1 = schaut nach rechts, -1 nach links. */
  side: number;
  hit: number;
  gone: number;
  x: number;
  z: number;
  walk: number;
}

/** Aus der Zeichnung ein stehendes Wesen bauen: Füsse bei y = 0, Mitte bei x = 0. */
export function creature(bild: string, hex: string): THREE.Group {
  const lines = readLines(bild);
  const g = new THREE.Group();
  if (lines.length === 0) return g;
  const b = boundsOf(lines);
  const k = TALL / Math.max(b.y1 - b.y0, (b.x1 - b.x0) * 0.85, 16);
  const at = ([x, y]: Pt, z = 0) => new THREE.Vector3((x - (b.x0 + b.x1) / 2) * k, (b.y1 - y) * k + 0.07, z);
  const light = `#${new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), 0.55).getHexString()}`;
  let eyes: THREE.Vector3 | null = null;
  let most = 0;
  lines.forEach((raw, i) => {
    const l = thin(raw, 1.4);
    if (l.length < 2) l.push(raw[raw.length - 1]);
    const shut = closed(raw);
    const curve = new THREE.CatmullRomCurve3(l.map((p) => at(p, i * 0.012)), shut, 'centripetal');
    const n = Math.min(120, l.length * 3);
    const tube = (r: number, color: string, z: number) => {
      const m = painted(new THREE.TubeGeometry(curve, n, r, 7, shut), color);
      m.position.z = z;
      g.add(m);
      if (!shut) for (const e of [curve.points[0], curve.points[curve.points.length - 1]]) {
        const c = painted(new THREE.SphereGeometry(r, 8, 6), color);
        c.position.copy(e).setZ(e.z + z);
        g.add(c);
      }
    };
    tube(0.115, '#2c2033', -0.07);
    tube(0.075, hex, 0.02);
    if (!shut) return;
    const shape = new THREE.Shape(l.map((p) => new THREE.Vector2(at(p).x, at(p).y)));
    const face = painted(new THREE.ShapeGeometry(shape), light, { finish: 'bemalt' });
    face.position.z = -0.02;
    const back = painted(new THREE.ShapeGeometry(shape).rotateY(Math.PI), light);
    back.scale.x = -1;
    back.position.z = -0.03;
    g.add(face, back);
    const area = Math.abs(THREE.ShapeUtils.area(shape.getPoints()));
    if (area > most) {
      most = area;
      const q = boundsOf([raw]);
      eyes = at([(q.x0 + q.x1) / 2 + (q.x1 - q.x0) * 0.1, q.y0 + (q.y1 - q.y0) * 0.36], 0.09);
    }
  });
  if (!eyes) {
    const top = lines.flat().filter((p) => p[1] < b.y0 + (b.y1 - b.y0) * 0.35);
    eyes = at([top.reduce((s, p) => s + p[0], 0) / top.length, top.reduce((s, p) => s + p[1], 0) / top.length], 0.1);
  }
  for (const s of [-1, 1]) {
    const white = painted(new THREE.SphereGeometry(0.17, 14, 10), '#ffffff', { finish: 'glanz' });
    white.position.set(eyes.x + s * 0.17, eyes.y, eyes.z + 0.02);
    const dot = painted(new THREE.SphereGeometry(0.085, 10, 8), '#1d1420', { finish: 'glanz' });
    dot.position.set(eyes.x + s * 0.17 + 0.045, eyes.y - 0.02, eyes.z + 0.14);
    g.add(white, dot);
  }
  return bake(g);
}

export function sketchSvg(bild: string, hex: string): string {
  return `<svg viewBox="-2 -2 68 68">${readLines(bild).map((l) => `<polyline points="${l.map((p) => p.join(',')).join(' ')}" fill="${closed(l) ? `${hex}55` : 'none'}" stroke="${hex}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`).join('')}</svg>`;
}

export class KritzelView extends View<SketchState> {
  private readonly cam = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
  private readonly bodies = new Map<PlayerId, Body>();
  private readonly rubber: THREE.Group;
  private readonly lane: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly inks = new Map<number, THREE.Object3D>();
  private readonly table = node('div', 'k-tafel', this.hud);
  private readonly cards = new Map<PlayerId, { root: HTMLElement; art: HTMLElement; bars: HTMLElement; bild: string }>();
  private readonly clock = node('div', 'f-uhr', this.hud);
  private readonly call = node('div', 'k-ruf', this.hud);

  constructor(init: ViewInit) {
    super(init);
    this.stage.mood({ top: '#3e4a78', mid: '#6d6a95', low: '#8a6f86', clouds: 0, sun: '#ffe3b8', sunPower: 3.1, sunFrom: [-6, 14, 9], ground: '#c98f63', fog: ['#6d6a95', 60, 160] });
    this.stage.shadowArea(12);
    this.group.add(this.desk());
    this.rubber = new THREE.Group();
    this.rubber.add(box(2, 1.15, RUBBER * 2, '#ff8fa8', 0.7, 0.62, 0), box(1.7, 1.17, RUBBER * 2 + 0.02, '#4d8fe0', -1.1, 0.62, 0), box(0.25, 1.19, RUBBER * 2 + 0.04, '#ffffff', -0.35, 0.62, 0));
    this.rubber.visible = false;
    this.lane = new THREE.Mesh(new THREE.PlaneGeometry(PAGE.x * 2, RUBBER * 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ff5a6e', transparent: true, opacity: 0, depthWrite: false }));
    this.lane.position.y = 0.06;
    this.lane.userData.own = true;
    this.group.add(this.rubber, this.lane);

    const ids = [...this.players.values()];
    this.table.classList.toggle('viele', ids.length > 4);
    const wide = Math.min(3.4, 17 / ids.length);
    ids.forEach((p, i) => {
      const f = this.figure(p.id, 2.5);
      const u = i - (ids.length - 1) / 2;
      f.root.position.set(u * wide, -2.05, -PAGE.z - 3.3 + Math.abs(u) * 0.1);
      const hex = FAIR_COLORS[p.color].hex;
      const root = new THREE.Group();
      const skin = new THREE.Group();
      const tag = nameTag(p);
      const bar = new Gauge(1.3, 0.15);
      const spot = ring(0.55, 0.72, hex, 0.75);
      spot.position.y = 0.05;
      root.add(skin, tag, bar.root, spot);
      root.visible = false;
      this.group.add(root);
      this.bodies.set(p.id, { root, skin, bild: '', tag, bar, spot, side: 1, hit: 0, gone: 0, x: 0, z: 0, walk: 0 });
      const card = node('div', 'k-karte', this.table);
      card.style.setProperty('--c', hex);
      const art = node('div', 'k-bild', card);
      card.appendChild(chip(p));
      const bars = node('div', 'k-werte', card);
      this.cards.set(p.id, { root: card, art, bars, bild: '-' });
    });
  }

  private desk(): THREE.Group {
    const g = new THREE.Group();
    for (let i = 0; i < 9; i++) g.add(box(46, 0.6, 2.9, i % 2 ? '#a9693f' : '#b67547', 0, -0.62, -9.6 + i * 2.92));
    // Zeichenblock: Karton, ein paar Blätter, oben das beste mit Karos
    const w = PAGE.x * 2 + 1;
    const d = PAGE.z * 2 + 1.1;
    g.add(box(w + 0.5, 0.18, d + 0.5, '#2f6fb0', 0, -0.23, 0), box(w + 0.12, 0.1, d + 0.12, '#e9dfc8', 0.05, -0.1, 0.04), box(w, 0.08, d, '#fffdf5', 0, -0.03, 0));
    for (let x = -Math.floor(PAGE.x); x <= PAGE.x; x++) g.add(box(0.025, 0.012, d, '#c9dff0', x, 0.012, 0));
    for (let z = -Math.floor(PAGE.z); z <= PAGE.z; z++) g.add(box(w, 0.012, 0.025, '#c9dff0', 0, 0.012, z));
    g.add(box(0.05, 0.016, d, '#f08a94', -PAGE.x + 0.45, 0.014, 0));
    for (let x = -PAGE.x; x <= PAGE.x + 0.1; x += 0.7) {
      const r = painted(new THREE.TorusGeometry(0.26, 0.045, 7, 18), '#d9dde6', { finish: 'metall' });
      r.rotation.y = Math.PI / 2;
      r.position.set(x, 0.02, -d / 2);
      g.add(r);
    }
    const pencil = (x: number, z: number, r: number, color: string, len = 7) => {
      const p = new THREE.Group();
      const part = (r0: number, r1: number, l: number, at: number, c: string) => {
        const m = painted(new THREE.CylinderGeometry(r1, r0, l, 6).rotateX(Math.PI / 2), c);
        m.position.z = at;
        p.add(m);
      };
      part(0.36, 0.36, len, 0, color);
      part(0.37, 0.1, 0.9, len / 2 + 0.45, '#f0cfa0');
      part(0.1, 0.01, 0.28, len / 2 + 1.02, color);
      part(0.375, 0.375, 0.5, -len / 2 - 0.2, '#d9dde6');
      part(0.36, 0.33, 0.45, -len / 2 - 0.65, '#ff8fa8');
      p.position.set(x, 0.02, z);
      p.rotation.y = r;
      g.add(p);
    };
    pencil(-10.6, 0.6, 0.12, '#ffb928');
    pencil(-12.1, 1.2, -0.1, '#3f9b3c');
    pencil(10.5, 1.4, 2.9, '#e5402f');
    pencil(12, -0.6, 0.2, '#8d49c4', 6);
    // Tintenfass und Kaffeetasse
    const jar = (x: number, z: number, r: number, h: number, c: string, lid: string) => {
      const a = painted(new THREE.CylinderGeometry(r, r * 1.08, h, 24), c, { finish: 'glanz' });
      a.position.set(x, h / 2 - 0.3, z);
      const b = painted(new THREE.CylinderGeometry(r * 0.86, r * 0.86, 0.1, 24), lid);
      b.position.set(x, h - 0.32, z);
      g.add(a, b);
    };
    jar(-10.8, -5.4, 1.1, 1.7, '#2f4f8f', '#1c2c55');
    jar(10.9, -5.2, 1.25, 2, '#fff0d2', '#6d4330');
    const ear = painted(new THREE.TorusGeometry(0.55, 0.15, 8, 20), '#fff0d2', { finish: 'glanz' });
    ear.position.set(12.4, 0.7, -5.2);
    g.add(ear);
    return bake(g);
  }

  update(s: SketchState, fx: FairFx[], dt: number, time: number): void {
    const board = s.phase === 'malen' || s.phase === 'schau';
    this.table.classList.toggle('weg', !board);
    this.table.classList.toggle('schau', s.phase === 'schau');
    for (const p of s.p) {
      const f = this.figures.get(p.id)!;
      f.play(s.phase === 'zeigen' && s.win === p.id ? 'jubel' : p.out ? 'stand' : s.phase === 'kampf' ? 'winken' : 'stand');
      f.update(dt);
      f.mouth(s.phase === 'kampf' && !p.out);
      const c = this.cards.get(p.id)!;
      if (c.bild !== p.bild) {
        c.bild = p.bild;
        c.art.innerHTML = sketchSvg(p.bild, this.hex(p.id));
      }
      c.root.classList.toggle('fertig', p.fertig);
      if (s.phase === 'schau') {
        const html = ([['Zacken', p.z1], ['Speck', p.z2], ['Beine', p.z3]] as const).map(([n, v]) => `<label>${n}<i style="--v:${v / 7}"></i></label>`).join('');
        if (c.bars.innerHTML.length === 0) c.bars.innerHTML = html;
      } else if (c.bars.innerHTML) c.bars.textContent = '';
      this.critter(p, this.bodies.get(p.id)!, s, dt, time);
    }
    for (const e of fx) this.event(e);
    const g = s.gummi;
    this.rubber.visible = !!g && g.an > 1.1;
    if (g) {
      this.rubber.position.set(g.x, 0, g.z);
      this.rubber.rotation.y = g.dir > 0 ? 0 : Math.PI;
      this.rubber.rotation.z = Math.sin(time * 30) * 0.03;
      this.lane.position.z = g.z;
      if (g.an > 1.3 && Math.abs(g.x) < PAGE.x) this.stage.fx.burst({ x: g.x, y: 0.2, z: g.z }, ['#ffb0c0', '#ffd5dc'], { n: 1, speed: 1.5, up: 1.5, size: 0.09, life: 0.7, spread: 1.6 });
    }
    this.lane.material.opacity = g ? (g.an < 1.3 ? 0.22 + Math.sin(time * 14) * 0.14 : 0.12) : 0;
    this.drops(s, time);

    const left = s.phase === 'malen' ? DRAW - s.pt : 45 - s.pt;
    this.clock.hidden = s.phase === 'schau' || s.phase === 'zeigen';
    setText(this.clock, String(Math.max(0, Math.ceil(left))));
    this.clock.classList.toggle('eng', left < 6);
    setText(this.call, s.phase === 'malen' ? (s.round === 1 ? 'Malt ein Wesen!' : 'Noch ein Bild – was hat gewonnen?') : s.phase === 'schau' ? 'Das können sie:' : s.phase === 'zeigen' ? (s.win ? `${this.name(s.win)} gewinnt!` : 'Unentschieden!') : '');
    this.score(s.p.map((p) => ({ id: p.id, text: String(p.pts), off: s.phase === 'kampf' && p.out })));
    const narrow = Math.max(1, 1.7 / this.cam.aspect);
    this.cam.position.set(Math.sin(time * 0.25) * 0.3, 9.6 * narrow, 14.6 * narrow);
    this.cam.lookAt(0, 0.7, -0.9);
  }

  private critter(p: Critter, b: Body, s: SketchState, dt: number, time: number): void {
    const show = s.phase !== 'malen' && !!p.bild;
    if (!show) {
      b.root.visible = false;
      b.gone = 0;
      return;
    }
    if (b.bild !== p.bild) {
      b.bild = p.bild;
      this.stage.remove(b.skin);
      b.skin = creature(p.bild, this.hex(p.id));
      b.root.add(b.skin);
      b.x = p.x;
      b.z = p.z;
    }
    b.gone = p.out ? b.gone + dt : 0;
    b.root.visible = b.gone < 0.45;
    const v = Math.min(9, Math.hypot(p.x - b.x, p.z - b.z) / Math.max(dt, 0.001));
    b.x = p.x;
    b.z = p.z;
    b.walk += dt * (4 + v * 1.7);
    b.hit = Math.max(0, b.hit - dt * 3.2);
    if (Math.abs(Math.sin(p.a)) > 0.25) b.side = damp(b.side, Math.sign(Math.sin(p.a)), 14, dt);
    const go = Math.min(1, v / 3);
    // Beim Vorstellen springen die Wesen der Reihe nach vom Papier auf.
    const rise = s.phase === 'schau' ? Math.min(1, Math.max(0, s.pt * 2.4 - 0.4)) : 1;
    const pop = rise + Math.sin(rise * Math.PI) * 0.35;
    b.root.position.set(p.x, 0, p.z);
    const dash = p.dash > 0 ? 1 : 0;
    const size = 0.86 + p.z2 * 0.03;
    const flat = 1 - b.hit * 0.4 * Math.abs(Math.sin(b.hit * 12)) - b.gone * 2;
    b.skin.scale.set(size * (Math.abs(b.side) < 0.15 ? 0.15 * Math.sign(b.side || 1) : b.side) * (1 + dash * 0.16 + b.hit * 0.25), size * pop * Math.max(0.05, flat) * (1 - dash * 0.1), size);
    b.skin.position.y = Math.abs(Math.sin(b.walk)) * 0.2 * go + (1 - rise) * -0.1;
    b.skin.rotation.set(-0.22, Math.cos(p.a) * -0.18, Math.sin(b.walk) * 0.13 * go + Math.sin(time * 2 + p.x) * 0.025 - dash * b.side * 0.3);
    const top = TALL * size + 0.35;
    b.tag.position.set(0, top + 0.42, 0);
    const h = 0.03 * lens.unit;
    const img = (b.tag.material.map as THREE.CanvasTexture).image as HTMLCanvasElement;
    b.tag.scale.set((h * img.width) / img.height, h, 1);
    b.bar.root.position.set(0, top, 0);
    const k = p.hp / p.max;
    b.bar.set(k, this.cam, k > 0.5 ? '#6fdc4b' : k > 0.25 ? '#ffb928' : '#ff4d3a');
    b.bar.root.visible = s.phase === 'kampf';
    b.tag.visible = s.phase !== 'schau';
  }

  private drops(s: SketchState, time: number): void {
    for (const t of s.tinte) {
      let o = this.inks.get(t.n);
      if (!o) {
        const g = new THREE.Group();
        const body = painted(new THREE.SphereGeometry(0.3, 18, 14), '#3a57d6', { finish: 'glanz' });
        const tip = painted(new THREE.ConeGeometry(0.235, 0.42, 18), '#3a57d6', { finish: 'glanz' });
        tip.position.y = 0.35;
        g.add(body, tip);
        o = g;
        this.inks.set(t.n, o);
        this.group.add(o);
      }
      o.position.set(t.x, 0.5 + Math.sin(time * 3 + t.n) * 0.1, t.z);
    }
    for (const [n, o] of this.inks) if (!s.tinte.some((t) => t.n === n)) {
      this.stage.remove(o);
      this.inks.delete(n);
    }
  }

  private event(e: FairFx): void {
    const { fx } = this.stage;
    const at = { x: e.x ?? 0, y: e.y ?? 1, z: e.z ?? 0 };
    const hex = this.hex(e.id);
    const b = e.id ? this.bodies.get(e.id) : undefined;
    if (e.k === 'treff') {
      if (b) b.hit = 1;
      fx.burst(at, [hex, '#2c2033', hex], { n: 14, speed: 4, up: 3, size: 0.11 });
      if ((e.v ?? 0) > 4.5) fx.word('PIEKS!', { ...at, y: 2.4 }, '#ffb928', 0.045, 0.6);
      this.stage.rumble(0.18);
    } else if (e.k === 'klirr') fx.word('KLONK!', { ...at, y: 2.2 }, '#ffffff', 0.045, 0.6);
    else if (e.k === 'radiert') {
      if (b) b.hit = 1;
      fx.word('RUBBEL!', { ...at, y: 2.4 }, '#ff8fa8', 0.06);
      this.stage.rumble(0.3);
    } else if (e.k === 'ko') {
      fx.burst(at, [hex, '#2c2033', hex, '#ffffff'], { n: 40, speed: 5, up: 5, size: 0.14, life: 1.3 });
      fx.blob({ x: at.x, y: 0.05, z: at.z }, hex, 0.7, 40);
      fx.word('ZERKNÜLLT!', { ...at, y: 2.2 }, '#ff6a4a', 0.065, 1.3);
      if (e.id) this.figures.get(e.id)?.play('treffer', 0.05);
      this.stage.rumble(0.45);
    } else if (e.k === 'nimm') fx.burst(at, ['#3a57d6', '#8fa4ff'], { n: 14, speed: 2.5, up: 3 });
    else if (e.k === 'warnung') fx.word('RADIERGUMMI!', { x: 0, y: 4.4, z: -PAGE.z - 2 }, '#ff8fa8', 0.055, 1.3);
  }

  tiles(): Tile[] {
    return [{ cam: this.cam }];
  }
}
