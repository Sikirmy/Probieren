// Tortenschlacht: ein Festplatz mit langem Buffet in der Mitte. Umgekippte Tische geben Deckung, und Sahne bleibt kleben.

import * as THREE from 'three';
import type { FairFx, PlayerId } from '@krawall/shared';
import { COURT, COVERS, COVER_H } from '../games/torten';
import type { PieKind, PieState } from '../games/torten';
import { bake, box, horizon, house, island, painted, ring } from '../stage/build';
import { bunting, crowd } from '../stage/crowd';
import { flowers, meadow, water } from '../stage/nature';
import { worldMat } from '../stage/racetrack';
import type { Spot, Tile } from '../stage/Stage';
import { TEAMS, act, scarf } from './act';
import { View, damp, node, setText } from './View';
import type { ViewInit } from './View';

const CREAM = '#fff3dc';

/** Tanzboden: Schachbrett in den Farben der beiden Teams. */
const parquet = () => worldMat(`
  vec2 p=vW.xz; float k=noise3(vec3(p.x*5.,1.,p.y*5.)),g=noise3(vec3(p.x*.4,2.,p.y*.4));
  vec2 f=fract(p/1.6),e=min(f,1.-f)*1.6; float m=mod(floor(p.x/1.6)+floor(p.y/1.6),2.);
  vec3 a=p.x<0.?vec3(.80,.36,.27):vec3(.30,.50,.76);
  vec3 c=mix(vec3(.90,.80,.64),a,m)*(.86+.2*k)*(.92+.16*g);
  c*=mix(.62,1.,smoothstep(.0,.05,min(e.x,e.y)));
  diffuseColor.rgb=c;`, 'tanzboden', 0.7);

/** Torte: Teller, Boden, Sahnerand und Kirschen. */
export function pie(k: PieKind): THREE.Group {
  const g = new THREE.Group();
  const top = k === 1 ? '#ffd23f' : CREAM;
  g.add(
    painted(new THREE.CylinderGeometry(0.34, 0.26, 0.1, 20), k === 1 ? '#f2a81d' : '#d99a55'),
    painted(new THREE.SphereGeometry(0.3, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1), top).translateY(0.05),
  );
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    g.add(painted(new THREE.SphereGeometry(0.085, 10, 8), top).translateX(Math.sin(a) * 0.27).translateY(0.08).translateZ(Math.cos(a) * 0.27));
  }
  g.add(painted(new THREE.SphereGeometry(0.075, 12, 9), '#d3202f').translateY(0.25));
  const out = bake(g);
  if (k === 2) out.scale.setScalar(2.1);
  return out;
}

export class TortenView extends View<PieState> {
  private readonly cam = new THREE.PerspectiveCamera(33, 1, 0.1, 400);
  private readonly points = node('div', 'f-stand', this.hud);
  private readonly clock = node('div', 'f-uhr neben', this.hud);
  private readonly banner = node('div', 'f-ruf', this.hud);
  private readonly pies = new Map<number, { o: THREE.Group; k: PieKind }>();
  private readonly extra = new Map<PlayerId, { hold: THREE.Group[]; blobs: THREE.Mesh[]; heap: THREE.Group; mark: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>; aim: THREE.Mesh; throwT: number }>();
  private readonly big = pie(2);
  private word = 0;

  constructor(init: ViewInit) {
    super(init);
    this.stage.mood({ low: '#ffe3d0', mid: '#a9dcf0', ground: '#d98f7a' });
    this.stage.shadowArea(16);
    const land = island(22, 17, '#8cc257', '#b9825a', 10, 15);
    land.position.y = -0.14;
    const sea = water(new THREE.CircleGeometry(170, 48).rotateX(-Math.PI / 2));
    sea.position.y = -9;
    this.group.add(land, sea, horizon(this.stage, 58, 1));
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(COURT.x * 2, COURT.z * 2).rotateX(-Math.PI / 2), parquet());
    floor.geometry.setAttribute('bahn', new THREE.BufferAttribute(new Float32Array(floor.geometry.getAttribute('position').count * 3), 3));
    floor.receiveShadow = true;
    floor.userData.own = true;
    this.group.add(floor);
    this.build();
    this.big.visible = false;
    this.group.add(this.big);
    for (const id of this.players.keys()) this.person(id);
  }

  private build(): void {
    const g = new THREE.Group();
    const { x: X, z: Z } = COURT;
    // Umrandung aus Holz mit Blumenkästen
    for (const s of [-1, 1]) {
      g.add(box(X * 2 + 0.5, 0.3, 0.3, '#9a6542', 0, 0.08, s * (Z + 0.15)), box(0.3, 0.3, Z * 2 + 0.5, '#9a6542', s * (X + 0.15), 0.08, 0));
    }
    // Das Buffet: weisses Tuch mit Girlande, darauf Kuchen und Etageren
    g.add(box(1.7, 0.86, Z * 2 - 0.5, '#fff6e4', 0, 0.43, 0), box(1.86, 0.08, Z * 2 - 0.34, '#fffaf0', 0, 0.88, 0));
    for (const s of [-1, 1]) {
      for (let i = 0; i < 16; i++) {
        const q = painted(new THREE.CircleGeometry(0.36, 14, Math.PI, Math.PI), i % 2 ? '#f2649b' : '#ffb928', { shadow: false });
        q.position.set(s * 0.94, 0.84, -Z + 0.62 + i * 0.77);
        q.rotation.y = (s * Math.PI) / 2;
        g.add(q);
      }
    }
    const cakes = ['#f2a3bd', '#8a5236', '#fff3dc', '#a9d68a', '#f7c95a'];
    for (let i = 0; i < 9; i++) {
      const z = -Z + 1 + i * 1.35;
      const c = cakes[i % 5];
      if (i % 3 === 1) {
        // Etagere, drei Stockwerke
        [0.52, 0.38, 0.24].forEach((r, k) => {
          g.add(painted(new THREE.CylinderGeometry(r, r, 0.05, 22), '#fffaf0').translateY(1 + k * 0.36).translateZ(z));
          for (let j = 0; j < 6 - k; j++) {
            const a = (j / (6 - k)) * Math.PI * 2;
            g.add(painted(new THREE.SphereGeometry(0.1, 10, 8), cakes[(j + k) % 5]).translateX(Math.sin(a) * (r - 0.12)).translateY(1.1 + k * 0.36).translateZ(z + Math.cos(a) * (r - 0.12)));
          }
        });
        g.add(painted(new THREE.CylinderGeometry(0.04, 0.04, 1.15, 8), '#d9a53a', { finish: 'metall' }).translateY(1.45).translateZ(z));
      } else {
        g.add(painted(new THREE.CylinderGeometry(0.44, 0.44, 0.32, 24), c).translateY(1.08).translateZ(z), painted(new THREE.CylinderGeometry(0.46, 0.45, 0.1, 24), i % 2 ? CREAM : '#fff').translateY(1.27).translateZ(z));
        for (let j = 0; j < 8; j++) {
          const a = (j / 8) * Math.PI * 2;
          g.add(painted(new THREE.SphereGeometry(0.065, 9, 7), '#d3202f').translateX(Math.sin(a) * 0.36).translateY(1.36).translateZ(z + Math.cos(a) * 0.36));
        }
      }
    }
    // Umgekippte Tische als Deckung
    for (const c of COVERS) {
      const team = c.x < 0 ? 0 : 1;
      const face = Math.sign(c.x);
      g.add(box(0.16, COVER_H, c.d * 2, '#c98a55', c.x - face * 0.16, COVER_H / 2, c.z), box(0.05, COVER_H * 0.8, c.d * 2 - 0.3, TEAMS[team], c.x - face * 0.26, COVER_H / 2, c.z));
      for (const s of [-1, 1]) for (const y of [0.22, COVER_H - 0.22]) g.add(box(0.7, 0.13, 0.13, '#8a5a3c', c.x + face * 0.26, y, c.z + s * (c.d - 0.18)));
    }
    // Festplatz: Häuser hinten, Lichterketten, Zuschauer an der Seite
    const walls = [['#f4c79a', '#cf6240'], ['#cfe0cf', '#b8573a'], ['#f3cfc6', '#cf6240'], ['#bcd8e2', '#b8573a'], ['#f7dca6', '#cf6240']];
    walls.forEach(([w, r], i) => {
      const h = house(4.4, 4 + (i % 2) * 0.7, 3.4, w, r);
      h.position.set((i - 2) * 5.3, 0, -11.6 + Math.abs(i - 2) * 0.5);
      h.rotation.y = -(i - 2) * 0.07;
      g.add(h);
    });
    const post = (x: number, z: number) => g.add(box(0.2, 5.4, 0.2, '#8a5a3c', x, 2.7, z), painted(new THREE.SphereGeometry(0.22, 14, 10), '#ffd35a', { finish: 'licht' }).translateX(x).translateY(5.5).translateZ(z));
    for (const x of [-12, -4, 4, 12]) post(x, -7.6);
    for (const s of [-1, 1]) post(s * 12.6, 5.4);
    for (const x of [-8, 0, 8]) g.add(bunting(new THREE.Vector3(x - 4, 5.2, -7.6), new THREE.Vector3(x + 4, 5.2, -7.6), 0.8));
    for (const s of [-1, 1]) g.add(bunting(new THREE.Vector3(s * 12, 5.2, -7.6), new THREE.Vector3(s * 12.6, 5.2, 5.4), 1));
    const spots: Spot[] = [];
    for (let i = 0; i < 34; i++) spots.push({ x: -10.6 + (i % 17) * 1.32 + Math.sin(i * 5) * 0.2, z: -7.9 - Math.floor(i / 17) * 0.8 + Math.cos(i * 3) * 0.12, r: Math.sin(i * 7) * 0.3, s: 1.15 + (i % 4) * 0.06 });
    for (const s of [-1, 1]) for (let i = 0; i < 8; i++) spots.push({ x: s * (12.6 + (i % 2) * 0.8), z: -4.6 + i * 1.15, r: -s * (Math.PI / 2) + Math.sin(i * 7) * 0.3, s: 1.15 + (i % 3) * 0.07 });
    this.group.add(bake(g), crowd(spots));
    this.group.add(
      this.stage.many('baum', [{ x: -16.6, z: -7, s: 1.8 }, { x: 16.8, z: -6, s: 1.7, r: 2 }]),
      this.stage.many('baum_rosa', [{ x: -17.2, z: 3.4, s: 1.5 }, { x: 17.4, z: 4.2, s: 1.6, r: 1 }]),
    );
    const free = (x: number, z: number) => (Math.abs(x) > X + 0.6 || Math.abs(z) > Z + 0.5) && (x / 21) ** 2 + (z / 16) ** 2 < 1;
    this.group.add(meadow(1300, -21, -16, 21, 16, free));
    this.group.add(flowers([...Array(70)].map((_, i) => ({ x: -10.5 + (i % 35) * 0.62, y: 0, z: 7.1 + Math.floor(i / 35) * 0.5 + Math.sin(i * 3) * 0.15 }))));
  }

  private person(id: PlayerId): void {
    const f = this.figure(id, 1.5);
    f.tag(true, true, 0.85);
    const hold = ([0, 1, 2] as PieKind[]).map((k) => {
      const q = pie(k);
      if (k === 2) q.scale.setScalar(1.7);
      q.visible = false;
      this.group.add(q);
      return q;
    });
    // Sahne am Körper: je Treffer eine Handvoll Kleckse
    const blobs = [...Array(12)].map((_, i) => {
      const a = i * 2.4;
      const b = painted(new THREE.SphereGeometry(0.15 + (i % 3) * 0.04, 12, 9).scale(1, 0.8, 0.6), CREAM);
      b.position.set(Math.sin(a) * 0.34 * f.size, (0.45 + ((i * 5) % 12) * 0.085) * f.size, Math.cos(a) * 0.32 * f.size);
      b.rotation.y = a;
      b.visible = false;
      f.root.add(b);
      return b;
    });
    const heap = new THREE.Group();
    [[1, 0, 0.5], [0.78, 0.55, 0.42], [0.52, 1, 0.34], [0.26, 1.35, 0.26]].forEach(([r, y, h]) => heap.add(painted(new THREE.TorusGeometry(r * 0.6, h * 0.9, 12, 26).rotateX(Math.PI / 2), CREAM).translateY(y + 0.2)));
    heap.add(painted(new THREE.SphereGeometry(0.24, 16, 12), '#d3202f').translateY(1.95));
    const mound = bake(heap);
    mound.visible = false;
    const mark = ring(0.66, 0.86, this.hex(id), 0.85);
    // Pfeil über dem Gegner, auf den man gerade zielt
    const aim = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.4, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: this.hex(id), toneMapped: false }));
    aim.userData.own = true;
    this.group.add(mound, mark, aim);
    this.extra.set(id, { hold, blobs, heap: mound, mark, aim, throwT: 0 });
  }

  update(s: PieState, fx: FairFx[], dt: number, time: number): void {
    if (!this.points.dataset.los) {
      this.points.dataset.los = '1';
      this.points.style.setProperty('--a', TEAMS[0]);
      this.points.style.setProperty('--b', TEAMS[1]);
      for (const p of s.p) scarf(this.figures.get(p.id)!, p.team);
    }
    for (const e of fx) this.event(e);
    const won = s.phase === 'pause' ? (s.score[0] > s.score[1] ? 0 : s.score[1] > s.score[0] ? 1 : -1) : -1;
    s.p.forEach((p, i) => {
      const f = this.figures.get(p.id);
      const q = this.extra.get(p.id);
      if (!f || !q) return;
      const buried = p.out > 0;
      q.throwT = Math.max(0, q.throwT - dt * 4);
      act(f, p, dt, time, { win: won === p.team, arms: true });
      f.root.visible = !(p.safe > 0 && Math.sin(time * 30) > 0.4);
      const armed = !buried && p.ammo > 0 && won < 0;
      const hand = new THREE.Vector3();
      if (buried) {
        // Nur Kopf und winkende Arme schauen heraus.
        f.root.position.y = -0.35;
        f.root.rotation.x = 0;
        f.arm('L', [0.6, 1, Math.sin(time * 9) * 0.4], 1);
        f.arm('R', [-0.6, 1, Math.cos(time * 9) * 0.4], 1);
        f.mouth(true);
      } else if (p.grab > 0) {
        f.arm('L', [0.35, 0.5, 1], 1);
        f.arm('R', [-0.35, 0.5, 1], 1);
      } else if (won !== p.team) {
        const k = q.throwT;
        // Ausholen beim Aufladen, dann nach vorn schleudern
        if (k > 0) f.arm('R', [-0.15, 0.4 - (1 - k) * 0.5, 1], 1);
        else f.arm('R', [-0.35, 0.7 + p.ch * 0.4, 0.35 - p.ch * 1.1], armed ? 1 : 0.2);
      }
      q.hold.forEach((o, k) => (o.visible = armed && p.next === k && p.grab <= 0 && q.throwT <= 0 && f.root.visible));
      const held = q.hold[p.next];
      f.hand('R', hand);
      held.position.copy(hand).y += p.next === 2 ? 0.3 : 0.12;
      held.rotation.set(-p.ch * 0.5, p.a, 0, 'YXZ');
      q.blobs.forEach((b, k) => (b.visible = !buried && k < p.cream * 5));
      q.heap.visible = buried;
      q.heap.position.set(p.x, 0, p.z);
      const grow = Math.min(1, (3 - p.out) * 6 + 0.2);
      q.heap.scale.set(grow, grow * (1 + Math.sin(time * 9) * 0.03), grow);
      q.mark.visible = !buried;
      q.mark.position.set(p.x, 0.03, p.z);
      q.mark.scale.setScalar(1 + p.ch * 0.4);
      const foe = s.p.find((o) => o.id === p.to);
      q.aim.visible = p.ch > 0 && !!foe && this.local.includes(p.id);
      if (foe) q.aim.position.set(foe.x + (i - s.p.length / 2) * 0.16, foe.y + 3.5 + Math.sin(time * 8) * 0.1, foe.z);
    });
    for (const [n, q] of this.pies) {
      if (s.pies.some((o) => o.n === n)) continue;
      this.pies.delete(n);
      this.stage.remove(q.o);
      this.group.remove(q.o);
    }
    for (const o of s.pies) {
      let q = this.pies.get(o.n);
      if (!q) {
        q = { o: pie(o.k), k: o.k };
        q.o.scale.multiplyScalar(1.35);
        this.pies.set(o.n, q);
        this.group.add(q.o);
      }
      q.o.position.set(o.x, o.y, o.z);
      // Die Sahneseite fliegt voran.
      q.o.rotation.set(Math.PI / 2 - Math.atan2(o.vy, Math.hypot(o.vx, o.vz)), Math.atan2(o.vx, o.vz), 0, 'YXZ');
      if (Math.random() < dt * 24) this.stage.fx.burst(o, [o.k === 1 ? '#ffd23f' : CREAM], { n: 1, speed: 0.5, up: 0.2, g: 5, size: 0.12, life: 0.5 });
    }
    this.big.visible = s.big !== null;
    if (s.big) {
      this.big.position.set(s.big.x, 0.35 + Math.abs(Math.sin(time * 3)) * 0.2, s.big.z);
      this.big.rotation.y = time * 1.4;
    }
    this.word -= dt;
    this.banner.classList.toggle('an', this.word > 0);
    setText(this.points, `${s.score[0]} : ${s.score[1]}`);
    setText(this.clock, s.golden ? 'Letzter Treffer!' : `${Math.ceil(s.left)}`);
    this.clock.classList.toggle('eng', s.golden || s.left < 10);
    const wide = Math.max(1, 1.72 / this.cam.aspect);
    this.cam.position.set(damp(this.cam.position.x, Math.sin(time * 0.15) * 0.6, 2, dt), 16.6 * wide, 20.8 * wide);
    this.cam.lookAt(0, 0.5, 0);
  }

  private shout(text: string, seconds = 1.5): void {
    setText(this.banner, text);
    this.word = seconds;
  }

  private splat(at: { x: number; y: number; z: number }, n: number, wide: number): void {
    const { fx } = this.stage;
    fx.burst(at, [CREAM, '#ffffff', '#f6d9b0', '#d3202f'], { n: n * 6, speed: 3 + wide, up: 3, size: 0.16, life: 0.9 });
    for (let i = 0; i < n; i++) fx.blob({ x: at.x + (Math.random() - 0.5) * wide, y: 0.03, z: at.z + (Math.random() - 0.5) * wide }, CREAM, 0.42, 16);
  }

  private event(e: FairFx): void {
    const at = { x: e.x ?? 0, y: e.y ?? 0, z: e.z ?? 0 };
    const { fx } = this.stage;
    switch (e.k) {
      case 'gong':
        this.shout('Torten frei!', 1.1);
        break;
      case 'gold':
        this.shout('Der nächste Punkt entscheidet!', 2.4);
        break;
      case 'wurf': {
        const q = e.id && this.extra.get(e.id);
        if (q) q.throwT = 1;
        break;
      }
      case 'klatsch':
        this.splat(at, e.id ? 4 : 3, 1);
        if (e.id) {
          fx.word('KLATSCH!', { ...at, y: 3.4 }, '#ffffff', 0.05, 0.7);
          this.stage.rumble(0.3);
        }
        break;
      case 'riesig':
        this.splat(at, 14, 4.6);
        fx.word('FLATSCH!', { ...at, y: 3.6 }, '#ffb928', 0.09, 1);
        this.stage.rumble(0.9);
        break;
      case 'gefangen':
        fx.word('GEFANGEN!', { ...at, y: 3.6 }, '#ffd23f', 0.06, 0.9);
        fx.burst(at, ['#ffd23f', '#ffffff'], { n: 22, speed: 4, up: 2, size: 0.12 });
        break;
      case 'begraben':
        this.splat(at, 10, 2.6);
        fx.word('EINGESAHNT!', { ...at, y: 4 }, '#ffffff', 0.07, 1.2);
        this.stage.rumble(0.7);
        break;
      case 'plopp':
        fx.puff(at, 7);
        break;
      case 'hopp':
        fx.puff({ ...at, y: 0.1 }, 3);
        break;
      case 'sieg':
        for (const x of [-6, 0, 6]) fx.burst({ x, y: 4, z: 0 }, ['#e5402f', '#ffb928', '#2b78d8', '#ffffff'], { n: 34, speed: 6, up: 5, g: 5, life: 1.8, size: 0.14 });
        break;
    }
  }

  tiles(): Tile[] {
    return [{ cam: this.cam }];
  }
}
