// Tresorknacker: nachts in der Bank. Unten die Tresorwand mit den Knackern, oben auf der Galerie der Wächter mit der Lampe.

import * as THREE from 'three';
import type { FairFx, PlayerId } from '@krawall/shared';
import { NUMBERS } from '../games/tresor';
import type { Cracker, VaultState } from '../games/tresor';
import { bake, box, painted } from '../stage/build';
import { Figure } from '../stage/Figure';
import type { Tile } from '../stage/Stage';
import { View, damp, node, setText } from './View';
import type { ViewInit } from './View';

const FLOOR2 = 3.75;

interface Safe {
  door: THREE.Group;
  dial: THREE.Group;
  lamps: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>[];
  loot: THREE.Group;
  open: number;
  turn: number;
}

export class TresorView extends View<VaultState> {
  private readonly cam = new THREE.PerspectiveCamera(33, 1, 0.1, 200);
  private readonly safes = new Map<PlayerId, Safe>();
  private readonly guard: Figure;
  private readonly torch = new THREE.Group();
  private readonly beam: THREE.Mesh<THREE.ConeGeometry, THREE.MeshBasicMaterial>;
  private readonly pool: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  private readonly clock = node('div', 'f-uhr', this.hud);
  private readonly shade = node('div', 't-licht', this.hud);
  private readonly call = node('div', 'k-ruf', this.hud);
  private face = 0;
  private readonly wide: number;

  constructor(init: ViewInit) {
    super(init);
    const n = this.players.size;
    this.wide = Math.max(6, (n - 1) * (n > 5 ? 1.08 : 1.3) + 3);
    this.stage.mood({ top: '#1d2347', mid: '#2f3567', low: '#3a2f5c', clouds: 0, sun: '#c9d4ff', sunPower: 2.3, sunFrom: [-5, 12, 10], ground: '#5a5488', fog: ['#2f3567', 60, 160] });
    this.stage.shadowArea(12);
    this.group.add(this.room());
    this.guard = new Figure(this.stage, { person: 'bruno', color: 7, name: '' }, 1.5);
    this.guard.body.traverse((o) => { if (o.name.startsWith('symbol_')) o.visible = false; });
    this.guard.root.position.y = FLOOR2;
    this.group.add(this.guard.root);
    // Schirmmütze, am Kopf befestigt
    const cap = new THREE.Group();
    const top = painted(new THREE.CylinderGeometry(0.4, 0.34, 0.2, 24), '#26305c');
    const band = painted(new THREE.CylinderGeometry(0.345, 0.345, 0.1, 24), '#ffb928');
    band.position.y = -0.13;
    const peak = painted(new THREE.CylinderGeometry(0.3, 0.3, 0.04, 20).scale(1, 1, 0.7), '#1a2040');
    peak.position.set(0, -0.17, 0.25);
    cap.add(top, band, peak);
    this.cap = cap;
    this.group.add(cap);
    const tube = painted(new THREE.CylinderGeometry(0.09, 0.06, 0.42, 12).rotateX(Math.PI / 2), '#ffb928');
    const glass = new THREE.Mesh(new THREE.CircleGeometry(0.085, 14), new THREE.MeshBasicMaterial({ color: '#fff6c8', toneMapped: false }));
    glass.position.z = 0.215;
    glass.userData.own = true;
    this.beam = new THREE.Mesh(new THREE.ConeGeometry(2.6, 9, 28, 1, true).translate(0, -4.5, 0).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffe9a0', transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
    this.beam.userData.own = true;
    this.torch.add(tube, glass, this.beam);
    this.group.add(this.torch);
    this.pool = new THREE.Mesh(new THREE.CircleGeometry(this.wide * 0.95, 40).rotateX(-Math.PI / 2).scale(1, 1, 0.45), new THREE.MeshBasicMaterial({ color: '#ffe08a', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.pool.position.set(0, 0.03, 2.4);
    this.pool.userData.own = true;
    this.group.add(this.pool);
    for (const id of this.players.keys()) {
      const f = this.figure(id, 1.3);
      f.tag(true, true, n > 5 ? 0.7 : 0.85);
      this.safes.set(id, this.safe(id));
    }
  }

  private readonly cap: THREE.Group;

  private room(): THREE.Group {
    const g = new THREE.Group();
    const w = this.wide + 5;
    for (let x = -w; x < w; x += 1.6) for (let z = -1; z < 8; z += 1.6) g.add(box(1.58, 0.1, 1.58, (Math.round(x / 1.6) + Math.round(z / 1.6)) & 1 ? '#6b6596' : '#7f79aa', x + 0.8, -0.05, z + 0.8));
    // Wand aus Schliessfächern
    g.add(box(w * 2, FLOOR2, 0.4, '#474a78', 0, FLOOR2 / 2, -1.2));
    for (let x = -w + 0.5; x < w; x += 0.92) for (let y = 0.35; y < FLOOR2 - 0.3; y += 0.62) g.add(box(0.84, 0.54, 0.08, (Math.round(x * 3 + y * 5) % 3) ? '#5d6294' : '#686da0', x, y, -0.98), box(0.1, 0.1, 0.06, '#d9b45a', x + 0.24, y, -0.92));
    // Galerie mit Geländer, dahinter Fenster zur Nacht
    g.add(box(w * 2, 0.26, 1.9, '#3a3560', 0, FLOOR2 - 0.13, -1.5), box(w * 2, 0.16, 0.18, '#d9b45a', 0, FLOOR2 - 0.05, -0.52));
    for (let x = -w; x <= w; x += 0.8) g.add(box(0.05, 0.62, 0.05, '#d9b45a', x, FLOOR2 + 0.31, -0.55));
    g.add(box(w * 2, 0.08, 0.1, '#d9b45a', 0, FLOOR2 + 0.64, -0.55), box(w * 2, 4.6, 0.3, '#3b3f70', 0, FLOOR2 + 2.3, -2.6));
    for (let x = -Math.floor(w / 3.2) * 3.2; x <= w; x += 3.2) {
      g.add(box(1.7, 2.4, 0.1, '#d9cfa8', x, FLOOR2 + 2, -2.42), box(1.46, 2.16, 0.12, '#24386e', x, FLOOR2 + 2, -2.41), box(0.08, 2.2, 0.14, '#d9cfa8', x, FLOOR2 + 2, -2.4), box(1.5, 0.08, 0.14, '#d9cfa8', x, FLOOR2 + 2.2, -2.4));
      const col = painted(new THREE.CylinderGeometry(0.22, 0.26, 4.4, 16), '#8b87b5');
      col.position.set(x + 1.6, FLOOR2 + 2.2, -2.2);
      g.add(col);
    }
    const moon = painted(new THREE.CircleGeometry(0.42, 24), '#fff3c0', { finish: 'glanz', shadow: false });
    moon.position.set(3.45, FLOOR2 + 2.75, -2.33);
    g.add(moon);
    // Teppich, Absperrung, Geldsäcke
    g.add(box(w * 1.9, 0.03, 2.3, '#8f3348', 0, 0.02, 3.2), box(w * 1.9, 0.034, 1.9, '#a94058', 0, 0.022, 3.2));
    for (const s of [-1, 1]) for (const [x, z, k] of [[this.wide + 0.4, 0.3, 1], [this.wide + 1.1, 0.9, 0.8], [this.wide + 1.5, 0, 1.1]]) {
      const sack = painted(new THREE.SphereGeometry(0.5 * k, 18, 14).scale(1, 0.95, 1), '#d8b98a');
      sack.position.set(s * x, 0.42 * k, z);
      const knot = painted(new THREE.ConeGeometry(0.22 * k, 0.34 * k, 12), '#c9a877');
      knot.position.set(s * x, 0.98 * k, z);
      knot.rotation.x = Math.PI;
      const coin = painted(new THREE.CylinderGeometry(0.17 * k, 0.17 * k, 0.03, 18).rotateX(Math.PI / 2), '#ffc928', { finish: 'metall' });
      coin.position.set(s * x, 0.45 * k, z + 0.48 * k);
      g.add(sack, knot, coin);
    }
    return bake(g);
  }

  private safe(id: PlayerId): Safe {
    const root = new THREE.Group();
    const hex = this.hex(id);
    const frame = new THREE.Group();
    frame.add(box(1.95, 0.22, 0.5, '#8d93ab', 0, 2.72, 0), box(1.95, 0.2, 0.5, '#8d93ab', 0, 0.1, 0), box(0.2, 2.6, 0.5, '#8d93ab', -0.88, 1.4, 0), box(0.2, 2.6, 0.5, '#8d93ab', 0.88, 1.4, 0), box(1.7, 2.5, 0.1, '#1c1a33', 0, 1.4, -0.2), box(1.6, 0.1, 0.4, '#5a5f80', 0, 1.25, 0));
    root.add(bake(frame));
    const loot = new THREE.Group();
    for (let i = 0; i < 9; i++) loot.add(painted(new THREE.BoxGeometry(0.42, 0.16, 0.24), '#ffc928', { finish: 'metall' }).translateX(-0.48 + (i % 3) * 0.47).translateY((i < 6 ? 0.29 : 1.39) + Math.floor((i % 6) / 3) * 0.17).translateZ(0.05));
    root.add(loot);
    const door = new THREE.Group();
    door.position.set(0.76, 1.41, 0.24);
    const leaf = new THREE.Group();
    leaf.position.x = -1.52;
    leaf.add(box(1.52, 2.36, 0.16, '#a9afc6', 0.76, 0, 0), box(1.3, 2.14, 0.06, '#c3c8da', 0.76, 0, 0.09), box(1.52, 0.09, 0.05, hex, 0.76, 1.04, 0.13), box(1.52, 0.09, 0.05, hex, 0.76, -1.04, 0.13));
    for (const y of [-0.8, 0.8]) leaf.add(box(0.16, 0.34, 0.2, '#7d829c', 1.5, y, 0.04));
    for (const [x, y] of [[0.2, 0.8], [1.32, 0.8], [0.2, -0.8], [1.32, -0.8]]) leaf.add(painted(new THREE.SphereGeometry(0.055, 10, 8), '#d9dde6', { finish: 'metall' }).translateX(x).translateY(y).translateZ(0.13));
    door.add(bake(leaf));
    const dial = new THREE.Group();
    const face = new THREE.Group();
    const disc = (r: number, d: number, c: string, z: number, finish = 'bemalt') => {
      const m = painted(new THREE.CylinderGeometry(r, r, d, 36).rotateX(Math.PI / 2), c, { finish });
      m.position.z = z;
      return m;
    };
    face.add(disc(0.52, 0.1, '#33232e', 0), disc(0.47, 0.12, '#fff6e4', 0.01), disc(0.2, 0.26, hex, 0.06, 'glanz'));
    for (let i = 0; i < 24; i++) {
      const w = (i / 24) * Math.PI * 2;
      const l = i % 6 ? 0.07 : 0.14;
      const t = box(i % 6 ? 0.02 : 0.045, l, 0.02, i === 0 ? '#e5402f' : '#33232e', Math.sin(w) * (0.44 - l / 2), Math.cos(w) * (0.44 - l / 2), 0.075);
      t.rotation.z = -w;
      face.add(t);
    }
    face.add(box(0.07, 0.34, 0.06, '#fff6e4', 0, 0, 0.2));
    dial.add(bake(face));
    dial.position.set(-0.76, 0.02, 0.16);
    const notch = painted(new THREE.ConeGeometry(0.09, 0.16, 3).rotateX(Math.PI), '#e5402f');
    notch.position.set(-0.76, 0.64, 0.17);
    door.add(dial, notch);
    root.add(door);
    const lamps = [...Array(NUMBERS)].map((_, i) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 10), new THREE.MeshBasicMaterial({ color: '#4a3040', toneMapped: false }));
      m.position.set((i - 1) * 0.34, 2.74, 0.28);
      m.userData.own = true;
      root.add(m);
      return m;
    });
    root.position.z = -0.75;
    root.name = id;
    this.group.add(root);
    this.roots.set(id, root);
    return { door, dial, lamps, loot, open: 0, turn: 0 };
  }

  private readonly roots = new Map<PlayerId, THREE.Group>();

  update(s: VaultState, fx: FairFx[], dt: number, time: number): void {
    for (const p of s.p) this.cracker(p, s, dt, time);
    for (const e of fx) this.event(e);
    // Wächter
    const w = s.w;
    const look = w.st === 'schaut' ? 1 : 0;
    const want = w.st === 'geht' ? (w.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : w.st === 'stutzt' ? (w.dir > 0 ? 0.9 : -0.9) : 0;
    this.face = damp(this.face, want, w.st === 'geht' ? 7 : 14, dt);
    const g = this.guard;
    g.root.position.x = w.x;
    g.root.position.z = -1.25;
    g.root.rotation.y = this.face;
    g.walk(w.st === 'geht' ? 1.6 : 0);
    g.update(dt);
    g.mouth(w.st === 'stutzt');
    const down = look ? -0.55 : -0.12;
    g.arm('R', [-0.15, -0.35 + down * 0.4, 1], 1, [0.05, down * 0.6, 1]);
    g.root.updateMatrixWorld(true);
    g.hand('R', this.torch.position);
    const sweep = look ? Math.sin(w.pt * 2.6) * 0.55 : 0;
    this.torch.rotation.set(-down * 1.15, this.face + sweep, 0, 'YXZ');
    this.beam.material.opacity = damp(this.beam.material.opacity, look ? 0.34 : 0.035, 12, dt);
    this.pool.material.opacity = damp(this.pool.material.opacity, look ? 0.3 : 0, 12, dt);
    const head = g.bone('kopf');
    if (head) {
      head.updateWorldMatrix(true, false);
      this.cap.position.setFromMatrixPosition(head.matrixWorld);
      this.cap.position.y += 0.98;
      this.cap.rotation.y = this.face;
      this.cap.scale.setScalar(1.55);
    }
    this.shade.className = `t-licht ${w.st}`;
    setText(this.call, w.st === 'schaut' ? 'KEINE BEWEGUNG!' : '');
    setText(this.clock, String(Math.ceil(s.left)));
    this.clock.classList.toggle('eng', s.left < 10);
    this.score(s.p.map((p) => ({ id: p.id, text: String(p.pts), off: p.st === 'erwischt' })));
    const narrow = Math.max(1, (this.wide / 7.4) * (1.78 / this.cam.aspect));
    this.cam.position.set(Math.sin(time * 0.2) * 0.25, 3.5 + narrow * 0.5, 13.4 * narrow + 1);
    this.cam.lookAt(0, 2.75, 0);
  }

  private cracker(p: Cracker, s: VaultState, dt: number, time: number): void {
    const f = this.figures.get(p.id)!;
    const q = this.safes.get(p.id)!;
    this.roots.get(p.id)!.position.x = p.x + 0.35;
    const spin = Math.atan2(Math.sin(p.a - q.turn), Math.cos(p.a - q.turn));
    q.turn += spin;
    q.dial.rotation.z = -p.a;
    q.open = damp(q.open, p.st === 'offen' ? 1 : 0, p.st === 'offen' ? 7 : 12, dt);
    q.door.rotation.y = q.open * 1.9;
    q.loot.visible = q.open > 0.03;
    q.lamps.forEach((l, i) => l.material.color.set(p.st === 'erwischt' ? (Math.sin(time * 18) > 0 ? '#ff3a2a' : '#5a2020') : p.st === 'offen' || i < p.n ? '#7dff5a' : '#4a3040'));
    // Steht seitlich am Schloss, damit man Gesicht und Rad sieht.
    f.root.position.set(p.x - 0.62, 0, 0.62);
    f.root.rotation.y = p.st === 'dreht' ? 2.05 : p.st === 'erwischt' ? 0.2 : 0.9;
    f.play(p.st === 'offen' ? 'jubel' : 'stand');
    f.update(dt);
    f.mouth(p.st === 'erwischt' || (s.w.st === 'schaut' && p.st === 'dreht'));
    if (p.st === 'erwischt') {
      f.arm('R', [-0.5, 1, 0.1]);
      f.arm('L', [0.5, 1, 0.1]);
    } else if (p.st === 'dreht') {
      const r = Math.sin(p.a) * 0.14;
      const u = Math.cos(p.a) * 0.14;
      f.arm('R', [-0.05 + r, 0.12 + u, 1], 1, [0.1 + r, 0.35 + u, 1]);
      f.arm('L', [0.25, -0.05, 0.9], 1, [-0.05, 0.5, 0.9]);
      if (s.w.st === 'schaut') f.root.rotation.z = Math.sin(time * 40) * 0.012;
      else f.root.rotation.z = 0;
    }
  }

  private event(e: FairFx): void {
    const { fx } = this.stage;
    const at = { x: (e.x ?? 0) + 0.35, y: e.y ?? 2, z: e.z ?? 0 };
    if (e.k === 'hm') fx.word('HM?', { x: this.guard.root.position.x, y: FLOOR2 + 3, z: -0.8 }, '#ffb928', 0.075, 0.9);
    else if (e.k === 'licht') this.stage.rumble(0.12);
    else if (e.k === 'klack') fx.word('KLACK!', { ...at, y: 3.1 }, '#7dff5a', 0.045);
    else if (e.k === 'erwischt') {
      fx.word('ERWISCHT!', { ...at, y: 3.2 }, '#ff6a4a', 0.07, 1.5);
      this.figures.get(e.id!)?.play('treffer', 0.05);
      this.stage.rumble(0.35);
    } else if (e.k === 'hatschi') {
      fx.word('HATSCHI!', { ...at, y: 3.3 }, this.hex(e.id), 0.085, 1.3);
      fx.puff({ x: at.x - 0.6, y: 1.9, z: 1.3 }, 12, 0.18, '#ffffff');
    } else if (e.k === 'offen') {
      fx.burst({ x: at.x, y: 1.5, z: 0 }, ['#ffc928', '#ffe38a', '#ffb11f'], { n: 34, speed: 3.5, up: 4.5, size: 0.12, life: 1.3 });
      fx.word('GOLD!', { ...at, y: 3.2 }, '#ffd23e', 0.075, 1.2);
    }
  }

  override dispose(): void {
    this.guard.dispose();
    super.dispose();
  }

  tiles(): Tile[] {
    return [{ cam: this.cam }];
  }
}
