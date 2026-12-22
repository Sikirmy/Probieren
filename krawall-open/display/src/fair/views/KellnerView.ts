// Kellner-Chaos: ein volles Wirtshaus von schräg oben. Der Tellerstapel neigt sich so, wie er gerade kippt.

import * as THREE from 'three';
import { FAIR_COLORS } from '@krawall/shared';
import type { FairFx, PlayerId } from '@krawall/shared';
import { MAX_PLATES, ROOM, TABLES } from '../games/kellner';
import type { WaiterState } from '../games/kellner';
import { bake, box, painted } from '../stage/build';
import { bunting } from '../stage/crowd';
import { Figure } from '../stage/Figure';
import type { Tile } from '../stage/Stage';
import { View, damp, node, setText } from './View';
import type { ViewInit } from './View';

const DISHES = ['teller_kloesse', 'teller_torte', 'teller_braten'];

interface Tray {
  root: THREE.Group;
  plates: THREE.Object3D[];
}

export class KellnerView extends View<WaiterState> {
  private readonly cam = new THREE.PerspectiveCamera(34, 1, 0.1, 300);
  private readonly trays = new Map<PlayerId, Tray>();
  private readonly orders: { root: THREE.Sprite; canvas: HTMLCanvasElement; map: THREE.CanvasTexture; n: number }[] = [];
  private readonly served: THREE.Object3D[][] = [];
  private readonly guests: Figure[] = [];
  private readonly clock = node('div', 'f-uhr', this.hud);
  private wetness = false;

  constructor(init: ViewInit) {
    super(init);
    this.stage.mood({ top: '#5b3a4a', mid: '#7d4c4a', low: '#5a3540', clouds: 0, sun: '#ffdca8', sunPower: 2.9, sunFrom: [5, 15, 8], ground: '#e0905a', fog: ['#5a3540', 60, 160] });
    this.stage.shadowArea(13);
    // Boden: Schachbrett
    const W = ROOM.w + 0.9;
    const D0 = -5.9;
    const D1 = ROOM.d + 0.9;
    const geo = new THREE.PlaneGeometry(W * 2, D1 - D0, 16, 11).toNonIndexed();
    geo.rotateX(-Math.PI / 2);
    const floor = painted(geo, '#fff', { shadow: false });
    const col = geo.getAttribute('color') as THREE.BufferAttribute;
    const c = new THREE.Color();
    for (let i = 0; i < col.count; i += 6) {
      const q = i / 6;
      c.set((q % 16) + Math.floor(q / 16) & 1 ? '#f0d6ac' : '#dc9f78');
      for (let k = 0; k < 6; k++) col.setXYZ(i + k, c.r, c.g, c.b);
    }
    floor.position.z = (D0 + D1) / 2;
    this.group.add(floor);
    // Wände: hinten hoch, seitlich halb, vorn offen
    const wall = '#f0c07a';
    this.group.add(box(W * 2 + 0.6, 4.2, 0.3, wall, 0, 2.1, D0 - 0.15), box(W * 2 + 0.6, 1.3, 0.34, '#9a5a3c', 0, 0.65, D0 - 0.12), box(W * 2 + 0.8, 0.22, 0.5, '#7a4030', 0, 4.25, D0 - 0.12));
    for (const s of [-1, 1]) this.group.add(box(0.3, 1.5, D1 - D0, '#9a5a3c', s * (W + 0.15), 0.75, (D0 + D1) / 2), box(0.44, 0.14, D1 - D0 + 0.1, '#7a4030', s * (W + 0.15), 1.55, (D0 + D1) / 2));
    this.group.add(box(W * 2 + 2, 0.5, D1 - D0 + 1.4, '#6d3d33', 0, -0.27, (D0 + D1) / 2 - 0.1));
    for (const [x, tone] of [[-6.6, '#8fd0e0'], [6.6, '#8fd0e0']] as const) {
      this.group.add(box(2.1, 1.7, 0.12, '#fff0d2', x, 2.75, D0 + 0.05), box(1.8, 1.4, 0.14, tone, x, 2.75, D0 + 0.06), box(0.1, 1.5, 0.18, '#fff0d2', x, 2.75, D0 + 0.07), box(1.9, 0.1, 0.18, '#fff0d2', x, 2.75, D0 + 0.07));
    }
    // Küchendurchreiche hinter der Theke
    this.group.add(box(5.4, 1.5, 0.12, '#5a2f2c', 0, 2.55, D0 + 0.04), box(5.8, 0.2, 0.5, '#fff0d2', 0, 1.75, D0 + 0.2), box(5.8, 0.24, 0.3, '#c9573a', 0, 3.4, D0 + 0.15));
    for (let i = 0; i < 9; i++) this.group.add(this.dish(-2.4 + i * 0.6, 1.86, D0 + 0.24, i));
    for (const x of [-1.62, 1.62]) {
      const t = this.stage.prop('theke');
      t.position.set(x, 0, -5.05);
      t.scale.set(1.08, 0.85, 0.9);
      this.group.add(t);
    }
    // Läufer vor der Theke: Hier wird geladen.
    this.group.add(box(6.8, 0.03, 1.0, '#c9443a', 0, 0.02, -3.95), box(6.4, 0.034, 0.7, '#e0634a', 0, 0.022, -3.95));

    this.group.add(this.decor(W, D0, D1));
    const chairs: { x: number; z: number; r: number; s: number }[] = [];
    TABLES.forEach((t, i) => {
      const o = this.stage.prop('tisch');
      o.position.set(t.x, 0, t.z);
      this.group.add(o);
      for (const a of [0.6, 2.2, 3.9, 5.4]) chairs.push({ x: t.x + Math.sin(a + i) * 1.02, z: t.z + Math.cos(a + i) * 1.02, r: a + i + Math.PI, s: 0.92 });
      const set = [0, 1, 2, 3].map((k) => {
        const p = this.dish(t.x + Math.sin(k * 1.6) * 0.42, 0.82, t.z + Math.cos(k * 1.6) * 0.42, k + i);
        p.visible = false;
        this.group.add(p);
        return p;
      });
      this.served.push(set);
      const canvas = document.createElement('canvas');
      canvas.width = 192;
      canvas.height = 150;
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, fog: false, toneMapped: false }));
      s.position.set(t.x, 2.35, t.z);
      s.renderOrder = 18;
      this.orders.push({ root: s, canvas, map, n: -1 });
      this.group.add(s);
    });
    this.group.add(this.stage.many('stuhl', chairs));
    for (const [x, z] of [[-8.6, -5], [8.6, -5], [-8.7, 5.8], [8.7, 5.8]]) {
      const p = this.stage.prop('pflanze');
      p.position.set(x, 0, z);
      p.scale.setScalar(1.2);
      this.group.add(p);
    }
    const bots: ('lotte' | 'bruno' | 'gerda')[] = ['bruno', 'gerda', 'lotte'];
    bots.forEach((person) => {
      const g = new Figure(this.stage, { person, color: 7, name: '' }, 1.2);
      g.body.traverse((o) => { if (o.name.startsWith('symbol_')) o.visible = false; });
      g.play('tanz');
      this.guests.push(g);
      this.group.add(g.root);
    });
    for (const p of this.players.values()) {
      const f = this.figure(p.id, 1.42);
      f.tag(true, true, 0.85);
      const root = new THREE.Group();
      const tray = this.stage.prop('tablett');
      tray.scale.setScalar(1.15);
      root.add(tray);
      // Rand in Spielerfarbe
      const rim = painted(new THREE.TorusGeometry(0.5, 0.035, 8, 30), FAIR_COLORS[p.color].hex);
      rim.rotation.x = Math.PI / 2;
      root.add(rim);
      const plates = [...Array(MAX_PLATES)].map((_, i) => {
        const d = this.stage.prop(DISHES[(i + p.color) % 3]);
        d.scale.setScalar(1.18);
        root.add(d);
        return d;
      });
      this.trays.set(p.id, { root, plates });
      this.group.add(root);
    }
  }

  /** Alles, was ein Wirtshaus gemütlich macht: Teppiche, Fässer, Bilder, Hängelampen, Kerzen und Tischdecken. */
  private decor(W: number, D0: number, D1: number): THREE.Group {
    const g = new THREE.Group();
    const round = (r: number, h: number, color: string, x: number, y: number, z: number, o = {}) => {
      const m = painted(new THREE.CylinderGeometry(r, r, h, 36), color, o);
      m.position.set(x, y, z);
      return m;
    };
    TABLES.forEach((t, i) => {
      const tone = ['#e5402f', '#2b78d8', '#3f9b3c', '#ffb928'][i % 4];
      g.add(round(1.75, 0.012, tone, t.x, 0.012, t.z, { shadow: false }), round(1.6, 0.014, '#fff0d2', t.x, 0.014, t.z, { shadow: false }), round(1.45, 0.016, tone, t.x, 0.016, t.z, { shadow: false }));
      g.add(round(0.84, 0.03, '#fff6e4', t.x, 0.8, t.z), round(0.62, 0.034, tone, t.x, 0.8, t.z), round(0.56, 0.038, '#fff6e4', t.x, 0.8, t.z));
      // Tischdecke hängt in Falten herunter
      const cloth = painted(new THREE.CylinderGeometry(0.85, 0.92, 0.3, 40, 1, true), '#fff6e4');
      const pos = cloth.geometry.getAttribute('position');
      for (let k = 0; k < pos.count; k++) if (pos.getY(k) < 0) {
        const s = 1 + Math.sin(Math.atan2(pos.getX(k), pos.getZ(k)) * 10) * 0.045;
        pos.setXYZ(k, pos.getX(k) * s, pos.getY(k), pos.getZ(k) * s);
      }
      cloth.geometry.computeVertexNormals();
      cloth.position.set(t.x, 0.66, t.z);
      g.add(cloth, round(0.06, 0.2, '#fffaf0', t.x, 0.92, t.z), round(0.13, 0.03, '#ffb928', t.x, 0.83, t.z));
      const flame = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8).scale(1, 1.9, 1), new THREE.MeshBasicMaterial({ color: '#ffd96a' }));
      flame.position.set(t.x, 1.09, t.z);
      flame.userData.own = true;
      this.group.add(flame);
    });
    // Holzvertäfelung und Bilder an der Rückwand
    for (let x = -W + 0.5; x < W; x += 0.95) g.add(box(0.72, 0.82, 0.04, '#b06a48', x, 0.68, D0 + 0.06), box(0.56, 0.64, 0.05, '#9a5a3c', x, 0.68, D0 + 0.065));
    for (const [x, w, h, tone] of [[-4.6, 0.9, 1.1, '#7fb8d8'], [-3.6, 0.7, 0.7, '#ffcf7a'], [3.7, 0.7, 0.9, '#8fcf8a'], [4.7, 0.95, 0.75, '#f2a0b0'], [-8.4, 0.8, 1.0, '#f2a0b0'], [8.4, 0.8, 1.0, '#ffcf7a']] as const) {
      g.add(box(w + 0.16, h + 0.16, 0.08, '#d9962f', x, 2.75, D0 + 0.05), box(w, h, 0.1, tone, x, 2.75, D0 + 0.055), box(w, h * 0.35, 0.11, '#5f9b4a', x, 2.75 - h * 0.325, D0 + 0.057));
      const sun = round(0.13, 0.02, '#fff3b8', x + w * 0.2, 2.75 + h * 0.2, D0 + 0.115);
      sun.rotation.x = Math.PI / 2;
      g.add(sun);
    }
    // Fässer in den Ecken, Kisten, Regal
    for (const s of [-1, 1]) {
      for (const [x, y, z] of [[7.6, 0.36, -5.35], [6.75, 0.36, -5.35], [7.18, 1.05, -5.35]]) {
        const f = painted(new THREE.CylinderGeometry(0.4, 0.4, 0.85, 18).rotateX(Math.PI / 2), '#a5683f');
        f.position.set(s * x, y, z);
        const lid = painted(new THREE.CylinderGeometry(0.33, 0.33, 0.04, 18).rotateX(Math.PI / 2), '#c98a55');
        lid.position.set(s * x, y, z + 0.43);
        g.add(f, lid, box(0.07, 0.12, 0.14, '#ffb928', s * x, y - 0.12, z + 0.5));
        for (const q of [-0.25, 0.25]) g.add(painted(new THREE.TorusGeometry(0.405, 0.03, 6, 20), '#5a5560', { finish: 'metall' }).translateX(s * x).translateY(y).translateZ(z + q));
      }
      // Bänke mit Kissen an der Seite
      g.add(box(0.6, 0.42, 5.4, '#8a4f36', s * (W - 0.3), 0.21, 0.6), box(0.58, 0.14, 5.3, '#c9443a', s * (W - 0.32), 0.48, 0.6));
      for (let k = 0; k < 4; k++) {
        const c = box(0.2, 0.44, 0.6, k % 2 ? '#ffb928' : '#3f8f93', s * (W - 0.12), 0.8, -1.4 + k * 1.35);
        c.rotation.z = s * 0.2;
        g.add(c);
      }
      g.add(bunting(new THREE.Vector3(s * (W + 0.1), 3.9, D0 + 0.4), new THREE.Vector3(s * 3.1, 3.9, D0 + 0.4), 0.5));
    }
    // Vorn: Türmatte und Schwelle
    g.add(box(3, 0.03, 0.9, '#7a8a4a', 0, 0.02, D1 - 0.6), box(2.7, 0.034, 0.64, '#9aa85a', 0, 0.022, D1 - 0.6));
    return bake(g);
  }

  private dish(x: number, y: number, z: number, i: number): THREE.Object3D {
    const d = this.stage.prop(DISHES[i % 3]);
    d.position.set(x, y, z);
    return d;
  }

  update(s: WaiterState, fx: FairFx[], dt: number, time: number): void {
    if (!this.wetness) {
      this.wetness = true;
      for (const q of s.puddles) {
        const m = new THREE.Mesh(new THREE.CircleGeometry(0.72, 26), new THREE.MeshStandardMaterial({ color: '#8fd4ea', roughness: 0.08, transparent: true, opacity: 0.75 }));
        m.rotation.x = -Math.PI / 2;
        m.scale.set(1.15, 0.9, 1);
        m.position.set(q.x, 0.03, q.z);
        m.receiveShadow = true;
        m.userData.own = true;
        this.group.add(m);
      }
    }
    for (const p of s.p) {
      const f = this.figures.get(p.id)!;
      f.root.position.set(p.x, 0, p.z);
      f.root.rotation.y = p.a;
      f.walk(p.da > 0 ? 7 : p.v);
      f.root.rotation.x = damp(f.root.rotation.x, p.da > 0 ? 0.45 : p.hit > 0 ? -0.22 : 0, 16, dt);
      if (p.da > 0 && Math.random() < dt * 60) this.stage.fx.burst({ x: p.x, y: 0.5, z: p.z }, ['#ffffff', this.hex(p.id)], { n: 2, speed: 0.6, up: 0.6, g: 0, size: 0.14, life: 0.4, spread: 0.4 });
      f.update(dt);
      const lean = Math.hypot(p.ox, p.oz);
      f.mouth(lean > 0.6 || p.hit > 0);
      const t = this.trays.get(p.id)!;
      // Tablett auf der erhobenen Hand.
      f.arm('R', [-0.75, 0.55, 0.35], 1, [-0.12, 1, 0.12]);
      if (lean > 0.55) f.arm('L', [0.9, 0.25 + Math.sin(time * 24) * 0.35, 0.1], 0.9);
      f.hand('R', t.root.position);
      t.root.position.y += 0.1;
      t.root.rotation.set(p.oz * 0.3, 0, -p.ox * 0.3);
      t.plates.forEach((d, i) => {
        d.visible = i < p.n;
        // Der Stapel biegt sich nach oben hin immer weiter.
        const bend = ((i + 1) / MAX_PLATES) ** 1.5 * 0.9;
        d.position.set(p.ox * bend, 0.05 + i * 0.135, p.oz * bend);
        d.rotation.set(p.oz * bend * 0.7, i * 1.3, -p.ox * bend * 0.7);
      });
    }
    s.guests.forEach((g, i) => {
      const f = this.guests[i];
      f.root.position.set(g.x, 0, g.z);
      f.root.rotation.y = g.a + Math.sin(time * 1.7 + i) * 0.6;
      f.update(dt);
    });
    s.tables.forEach((t, i) => {
      const o = this.orders[i];
      o.root.visible = t.want > 0;
      if (t.want > 0 && t.want !== o.n) this.bubble(o, t.want);
      o.n = t.want;
      const urge = Math.min(1, t.wait / 14);
      const k = 1.5 + Math.sin(time * (4 + urge * 8) + i) * (0.05 + urge * 0.06);
      o.root.scale.set(k, k * 0.78, 1);
    });
    for (const e of fx) this.event(e);
    this.score(s.p.map((p) => ({ id: p.id, text: String(p.pts) })));
    setText(this.clock, `${Math.ceil(s.left)}`);
    this.clock.classList.toggle('eng', s.left < 11);
    const narrow = Math.max(1, 1.62 / this.cam.aspect);
    this.cam.position.set(Math.sin(time * 0.17) * 0.4, 15.2 * narrow, 0.9 + 14.6 * narrow);
    this.cam.lookAt(0, 0, 0.55);
  }

  /** Sprechblase mit Klingel und Zahl der gewünschten Teller. */
  private bubble(o: { canvas: HTMLCanvasElement; map: THREE.CanvasTexture }, n: number): void {
    const x = o.canvas.getContext('2d')!;
    x.clearRect(0, 0, 192, 150);
    x.beginPath();
    x.roundRect(6, 6, 180, 106, 34);
    x.moveTo(78, 110);
    x.lineTo(96, 144);
    x.lineTo(114, 110);
    x.fillStyle = '#fff6e4';
    x.fill();
    // Teller
    x.fillStyle = '#33232e';
    x.beginPath();
    x.ellipse(60, 72, 34, 13, 0, 0, 7);
    x.fill();
    x.fillStyle = '#e5402f';
    x.beginPath();
    x.arc(60, 66, 22, Math.PI, 0);
    x.fill();
    x.fillStyle = '#33232e';
    x.beginPath();
    x.arc(60, 41, 6, 0, 7);
    x.fill();
    x.font = '70px Chango, "Trebuchet MS", sans-serif';
    x.textBaseline = 'middle';
    x.fillText(String(n), 112, 64);
    o.map.needsUpdate = true;
  }

  private event(e: FairFx): void {
    const at = { x: e.x ?? 0, y: e.y ?? 1, z: e.z ?? 0 };
    const { fx } = this.stage;
    if (e.k === 'klirr') {
      fx.word('KLIRR!', { ...at, y: 2.4 }, '#ff8a6a', 0.06);
      fx.burst(at, ['#fff6e4', '#ffffff', '#d98d5a', '#e5402f'], { n: 24, speed: 3.2, up: 2.5, size: 0.09 });
      fx.blob({ ...at, y: 0.03 }, '#c98a4a', 0.32, 8);
    } else if (e.k === 'serviert') {
      const i = TABLES.findIndex((t) => Math.abs(t.x - at.x) < 0.1 && Math.abs(t.z - at.z) < 0.1);
      const free = this.served[i]?.find((d) => !d.visible);
      if (free) free.visible = true;
      fx.word('+1', { ...at, y: 2.2 }, this.hex(e.id), 0.05, 0.7);
    } else if (e.k === 'satt') {
      const i = TABLES.findIndex((t) => Math.abs(t.x - at.x) < 0.1 && Math.abs(t.z - at.z) < 0.1);
      this.served[i]?.forEach((d) => (d.visible = false));
      fx.word('MJAM! +1', { ...at, y: 2.7 }, '#6fdc4b', 0.06, 1);
      fx.burst({ ...at, y: 1.3 }, ['#6fdc4b', '#ffb928', '#fff6e4'], { n: 18, speed: 2.5, up: 3 });
    } else if (e.k === 'dash') {
      fx.puff({ ...at, y: 0.15 }, 7, 0.2);
    } else if (e.k === 'bumm' && (e.v ?? 0) > 2.4) {
      fx.word('RUMMS!', { ...at, y: 2.4 }, '#ffffff', 0.05, 0.6);
      this.stage.rumble(0.25);
    }
  }

  tiles(): Tile[] {
    return [{ cam: this.cam }];
  }

  override dispose(): void {
    this.guests.forEach((g) => g.dispose());
    for (const o of this.orders) {
      o.map.dispose();
      o.root.material.dispose();
    }
    super.dispose();
  }
}
