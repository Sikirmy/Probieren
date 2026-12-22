// Angelkönig: ein Bergsee am Abend. Alle stehen nebeneinander auf dem Steg und schauen in die Kamera, der See liegt davor.

import * as THREE from 'three';
import { mulberry32 } from '@krawall/shared';
import type { FairFx, PlayerId } from '@krawall/shared';
import { BOOT, DOCK, FISH, GOLD } from '../games/angeln';
import type { Angler, FishState } from '../games/angeln';
import { Gauge, bake, box, horizon, painted } from '../stage/build';
import { meadow, water } from '../stage/nature';
import type { Tile } from '../stage/Stage';
import { View, damp, node, setText } from './View';
import type { ViewInit } from './View';

const LEVEL = -0.45;
const SEG = 9;
const ROD = 2.3;
const TONES = [['#8fc4e8', '#e8f4ff'], ['#7fae4a', '#f2e3a0'], ['#5f8f6a', '#e9e2b0'], ['#ffb11f', '#ffe38a'], ['#6d4a35', '#3b2a22']];

/** Fisch entlang +z, Mitte im Ursprung, etwa `len` lang. */
function fishBody(k: number): THREE.Group {
  const g = new THREE.Group();
  const len = FISH[k].len;
  const [back, belly] = TONES[k];
  if (k === BOOT) {
    const shaft = painted(new THREE.CylinderGeometry(0.2, 0.18, 0.55, 14), back);
    shaft.position.set(0, 0.25, -0.12);
    const foot = painted(new THREE.SphereGeometry(0.21, 14, 10).scale(1, 0.75, 1.75), back);
    foot.position.set(0, -0.05, 0.12);
    const sole = painted(new THREE.SphereGeometry(0.22, 14, 8).scale(1, 0.3, 1.75), belly);
    sole.position.set(0, -0.2, 0.12);
    const lace = box(0.24, 0.05, 0.05, '#ffd35a', 0, 0.12, 0.08);
    g.add(shaft, foot, sole, lace);
    return bake(g);
  }
  const body = painted(new THREE.SphereGeometry(0.5, 20, 14).scale(len * 0.27, len * 0.42, len * 0.8), back, { finish: 'glanz' });
  const low = painted(new THREE.SphereGeometry(0.5, 20, 14).scale(len * 0.25, len * 0.34, len * 0.74), belly, { finish: 'glanz' });
  low.position.y = -len * 0.055;
  g.add(body, low);
  for (const s of [-1, 1]) {
    const tail = painted(new THREE.SphereGeometry(0.5, 12, 8).scale(len * 0.06, len * 0.34, len * 0.17), back);
    tail.position.set(0, s * len * 0.12, -len * 0.47);
    tail.rotation.x = s * 0.75;
    const eye = painted(new THREE.SphereGeometry(len * 0.075, 10, 8), '#ffffff', { finish: 'glanz' });
    eye.position.set(s * len * 0.105, len * 0.06, len * 0.25);
    const dot = painted(new THREE.SphereGeometry(len * 0.042, 8, 6), '#1d1420');
    dot.position.set(s * len * 0.15, len * 0.065, len * 0.285);
    g.add(tail, eye, dot);
  }
  const fin = painted(new THREE.SphereGeometry(0.5, 12, 8).scale(len * 0.05, len * 0.2, len * 0.36), belly);
  fin.position.y = len * 0.2;
  g.add(fin);
  return bake(g);
}

function shadowShape(len: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, len * 0.45);
  s.bezierCurveTo(len * 0.22, len * 0.4, len * 0.2, -len * 0.1, len * 0.04, -len * 0.3);
  s.lineTo(len * 0.17, -len * 0.5);
  s.lineTo(0, -len * 0.42);
  s.lineTo(-len * 0.17, -len * 0.5);
  s.lineTo(-len * 0.04, -len * 0.3);
  s.bezierCurveTo(-len * 0.2, -len * 0.1, -len * 0.22, len * 0.4, 0, len * 0.45);
  return new THREE.ShapeGeometry(s, 8).rotateX(-Math.PI / 2).rotateY(Math.PI);
}

interface Gear {
  rod: THREE.Group;
  bob: THREE.Group;
  bar: Gauge;
  mark: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  bucket: THREE.Group;
  pile: THREE.Object3D[];
  tip: THREE.Vector3;
  lean: number;
  whip: number;
  up: number;
}

export class AngelnView extends View<FishState> {
  private readonly cam = new THREE.PerspectiveCamera(30, 1, 0.1, 300);
  private readonly gear = new Map<PlayerId, Gear>();
  private readonly fish = new Map<number, { o: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; k: number }>();
  private readonly lines: THREE.InstancedMesh;
  private readonly fly: { o: THREE.Object3D; from: THREE.Vector3; to: THREE.Vector3; t: number; id: PlayerId }[] = [];
  private readonly clock = node('div', 'f-uhr', this.hud);
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(init: ViewInit) {
    super(init);
    this.stage.mood({ top: '#4a86c8', mid: '#ffd9a8', low: '#ffb98a', sun: '#ffd19a', sunPower: 3.6, sunFrom: [-10, 11, 8], ground: '#7fa05a', fog: ['#ffd2a4', 45, 150] });
    this.stage.shadowArea(13);
    const lake = water(new THREE.PlaneGeometry(90, 60).rotateX(-Math.PI / 2), { deep: '#17688f', light: '#3fa9bd', scale: 0.72, flow: 0.16 });
    lake.position.set(0, LEVEL, 16);
    this.group.add(lake, this.shore(), horizon(this.stage, 62, 4));
    this.plants();

    const ids = [...this.players.keys()];
    this.lines = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.018, 0.018, 1, 5), new THREE.MeshBasicMaterial({ color: '#ffffff' }), ids.length * SEG);
    this.lines.frustumCulled = false;
    ids.forEach((_, i) => { for (let k = 0; k < SEG; k++) this.lines.setColorAt(i * SEG + k, new THREE.Color('#ffffff')); });
    this.group.add(this.lines);
    for (const id of ids) {
      const f = this.figure(id, 1.45);
      f.tag(true, true, ids.length > 5 ? 0.72 : 0.9);
      const hex = this.hex(id);
      const rod = new THREE.Group();
      const stick = painted(new THREE.CylinderGeometry(0.018, 0.045, ROD, 8), '#7a4a2c');
      stick.position.y = ROD / 2;
      const grip = painted(new THREE.CylinderGeometry(0.065, 0.065, 0.5, 10), hex);
      const reel = painted(new THREE.CylinderGeometry(0.13, 0.13, 0.1, 14).rotateZ(Math.PI / 2), '#d9dde6', { finish: 'metall' });
      reel.position.set(0.02, 0.32, 0.12);
      rod.add(stick, grip, reel);
      const bob = new THREE.Group();
      const low = painted(new THREE.SphereGeometry(0.17, 14, 10), '#ffffff', { finish: 'glanz' });
      const cap = painted(new THREE.SphereGeometry(0.175, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), hex, { finish: 'glanz' });
      const pin = box(0.035, 0.22, 0.035, '#33232e', 0, 0.24, 0);
      bob.add(low, cap, pin);
      const bar = new Gauge(1.35, 0.18);
      const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 6.4).rotateX(-Math.PI / 2).translate(0, 0, 4.6), new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.4, depthWrite: false }));
      mark.userData.own = true;
      const bucket = new THREE.Group();
      const pail = painted(new THREE.CylinderGeometry(0.38, 0.29, 0.55, 20, 1, true), '#cfd6de', { finish: 'metall' });
      pail.position.y = 0.28;
      (pail.material as THREE.Material).side = THREE.DoubleSide;
      const band = painted(new THREE.TorusGeometry(0.385, 0.035, 8, 24).rotateX(Math.PI / 2), hex);
      band.position.y = 0.54;
      bucket.add(pail, band);
      this.group.add(rod, bob, bar.root, mark, bucket);
      this.gear.set(id, { rod, bob, bar, mark, bucket, pile: [], tip: new THREE.Vector3(), lean: 0, whip: 0, up: 0 });
    }
  }

  private shore(): THREE.Group {
    const g = new THREE.Group();
    const land = painted(new THREE.CylinderGeometry(30, 31, 3, 60).scale(1, 1, 0.62), '#86b452', { shadow: false });
    land.position.set(0, -1.62, DOCK - 19.6);
    const sand = painted(new THREE.CylinderGeometry(31, 32, 3, 60).scale(1, 1, 0.62), '#ecd09a', { shadow: false });
    sand.position.set(0, -1.86, DOCK - 19.4);
    g.add(land, sand);
    // Steg aus Bohlen auf Pfählen
    const rnd = mulberry32(5);
    for (let x = -11.2; x <= 11.2; x += 0.58) g.add(box(0.53, 0.14, 2.6 + rnd() * 0.16, ['#b98556', '#c4915f', '#ad7a4d'][Math.floor(rnd() * 3)], x, -0.07, DOCK + 0.05));
    for (const z of [-1.05, 1.1]) g.add(box(22.8, 0.16, 0.2, '#8a5b38', 0, -0.2, DOCK + z));
    for (let x = -11; x <= 11; x += 3.66) for (const z of [-1.2, 1.35]) {
      const p = painted(new THREE.CylinderGeometry(0.15, 0.17, 2, 12), '#7a4f31');
      p.position.set(x, z > 0 ? -0.72 : -0.55, DOCK + z);
      g.add(p);
    }
    // Hütte links, Boot rechts
    const hut = new THREE.Group();
    hut.add(box(3.4, 2.3, 2.6, '#c9563f', 0, 1.15, 0), box(0.95, 1.6, 0.1, '#fff0d2', 0.6, 0.8, 1.31), box(0.75, 1.4, 0.12, '#5a3a30', 0.6, 0.75, 1.32), box(0.8, 0.7, 0.1, '#fff0d2', -0.8, 1.35, 1.31), box(0.62, 0.52, 0.12, '#ffe39a', -0.8, 1.35, 1.32));
    for (const s of [-1, 1]) {
      const r = box(2.3, 0.18, 3.1, '#5a4a52', s * 0.95, 2.75, 0);
      r.rotation.z = -s * 0.62;
      hut.add(r);
    }
    hut.position.set(-10.4, 0, DOCK - 4.4);
    hut.rotation.y = 0.35;
    g.add(hut);
    return bake(g);
  }

  private plants(): void {
    const put = (name: string, list: [number, number, number][]) => this.group.add(this.stage.many(name, list.map(([x, z, s], i) => ({ x, y: -0.12, z, s, r: i * 1.7 }))));
    put('tanne', [[-14, -11, 2.2], [-6.5, -12, 2.5], [-3.4, -13.5, 2.1], [4, -12.5, 2.4], [7.6, -11, 2.7], [11, -12, 2.2], [14.6, -9.5, 2.5], [-17, -8.5, 2.4], [0.5, -14.5, 2.7], [17.5, -11, 2.3]]);
    put('busch', [[-7.2, -7.4, 1.3], [-2.4, -7.9, 1.1], [3, -7.6, 1.4], [8.6, -7.2, 1.2], [12.5, -6.8, 1.5]]);
    this.group.add(meadow(420, -15, DOCK - 7, 15, DOCK - 1.7, (x, z) => (Math.hypot(x + 10.4, z - DOCK + 4.4) < 2.6 ? false : 1), '#8fbf52', 9));
    // Schilf und Seerosen am Rand
    const g = new THREE.Group();
    const rnd = mulberry32(8);
    for (let i = 0; i < 46; i++) {
      const s = i % 2 ? 1 : -1;
      const x = s * (10.6 + rnd() * 3.4);
      const z = -2.6 + rnd() * 5;
      const h = 0.9 + rnd() * 0.9;
      const r = painted(new THREE.CylinderGeometry(0.015, 0.035, h, 5), '#6f9b45');
      r.position.set(x, LEVEL + h / 2, z);
      r.rotation.z = (rnd() - 0.5) * 0.3;
      g.add(r);
      if (i % 3 === 0) {
        const c = painted(new THREE.CapsuleGeometry(0.055, 0.22, 4, 8), '#7a4a2c');
        c.position.set(x, LEVEL + h, z);
        g.add(c);
      }
    }
    for (const [x, z, r] of [[-9.8, 2.8, 0.55], [-10.6, 3.7, 0.42], [10, 3.4, 0.5], [10.9, 2.4, 0.6], [-9.2, 4.6, 0.36]]) {
      const pad = painted(new THREE.CylinderGeometry(r, r, 0.04, 20, 1, false, 0.3, 5.7), '#5fa04a');
      pad.position.set(x, LEVEL + 0.04, z);
      const bloom = painted(new THREE.SphereGeometry(r * 0.3, 10, 8).scale(1, 0.7, 1), '#ff9fc0');
      bloom.position.set(x + r * 0.2, LEVEL + 0.12, z);
      g.add(pad, bloom);
    }
    this.group.add(bake(g));
  }

  update(s: FishState, fx: FairFx[], dt: number, time: number): void {
    s.p.forEach((p, i) => this.angler(p, i, dt, time));
    this.lines.instanceMatrix.needsUpdate = true;
    if (this.lines.instanceColor) this.lines.instanceColor.needsUpdate = true;
    // Schatten unter Wasser
    for (const f of s.f) {
      let e = this.fish.get(f.n);
      if (!e) {
        const gold = f.k === GOLD;
        const o = new THREE.Mesh(shadowShape(FISH[f.k].len * 1.6), new THREE.MeshBasicMaterial({ color: gold ? '#ffc928' : '#07283f', transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
        o.userData.own = true;
        e = { o, k: f.k };
        this.fish.set(f.n, e);
        this.group.add(o);
      }
      e.o.position.set(f.x, LEVEL + 0.03, f.z);
      e.o.rotation.y = f.a + Math.sin(time * 5 + f.n) * 0.14;
      e.o.material.opacity = damp(e.o.material.opacity, f.k === GOLD ? 0.95 : 0.72, 2, dt);
      if (f.k === GOLD && Math.random() < dt * 5) this.stage.fx.burst({ x: f.x, y: LEVEL + 0.1, z: f.z }, ['#ffe38a'], { n: 1, speed: 0.4, up: 1.4, size: 0.06, life: 0.7, g: 1 });
    }
    for (const [n, e] of this.fish) if (!s.f.some((f) => f.n === n)) {
      this.stage.remove(e.o);
      this.fish.delete(n);
    }
    for (const e of fx) this.event(e, s);
    this.flying(dt);
    setText(this.clock, String(Math.ceil(s.left)));
    this.clock.classList.toggle('eng', s.left < 10);
    this.score(s.p.map((p) => ({ id: p.id, text: `${p.kg} kg` })));
    const narrow = Math.max(1, 1.7 / this.cam.aspect);
    this.cam.position.set(Math.sin(time * 0.2) * 0.3, 7.6 * narrow, 0.6 + 15.4 * narrow);
    this.cam.lookAt(0, 0.2, -0.9);
  }

  private angler(p: Angler, i: number, dt: number, time: number): void {
    const f = this.figures.get(p.id)!;
    const g = this.gear.get(p.id)!;
    const fight = p.st === 'drill';
    f.root.position.set(p.x, 0, p.z);
    f.root.rotation.y = p.a * 0.7;
    g.lean = damp(g.lean, fight ? (p.zieht ? 0.24 : -0.22) : p.st === 'biss' ? 0.1 : 0, 9, dt);
    f.root.rotation.x = g.lean + (fight && p.zieht ? Math.sin(time * 34) * 0.025 : 0);
    f.play(p.st === 'fang' ? 'jubel' : 'stand');
    f.update(dt);
    f.mouth(p.st === 'biss' || (fight && p.zieht) || p.st === 'fang');
    // Rute: beim Ausholen nach hinten, beim Werfen nach vorn, im Drill gebogen nach oben.
    const cast = p.st === 'wurf' ? Math.min(1, p.pt / 0.3) : 0;
    g.up = damp(g.up, p.st === 'ziel' ? 1.15 : p.st === 'wurf' ? 0.15 : fight ? 0.95 : p.st === 'pause' ? 1.1 : 0.5, cast ? 16 : 8, dt);
    const crank = fight ? Math.sin(time * Math.max(2, p.v)) * 0.12 : 0;
    if (p.st !== 'fang') {
      f.arm('R', [-0.28, -0.12 + g.up * 0.28, 0.95], 1, [0.12, 0.1 + g.up * 0.3, 0.95]);
      f.arm('L', [0.3, -0.35 + crank, 0.8], 1, [-0.45, 0.15 + crank, 0.8]);
    }
    f.hand('R', g.rod.position);
    const w = Math.atan2(p.ox - p.x, p.oz - p.z);
    const dir = new THREE.Vector3(Math.sin(p.st === 'ziel' ? p.a : w) * Math.cos(g.up), Math.sin(g.up), Math.cos(w) * Math.cos(g.up)).normalize();
    g.rod.quaternion.copy(this.q.setFromUnitVectors(this.up, dir));
    g.tip.copy(g.rod.position).addScaledVector(dir, ROD);
    // Schwimmer
    const arc = p.st === 'wurf' ? Math.sin(Math.min(1, p.pt / 0.65) * Math.PI) * 2.6 : 0;
    const idle = p.st === 'ziel' || p.st === 'pause' || p.st === 'fang';
    const dive = p.st === 'biss' ? -0.2 + Math.sin(time * 26) * 0.12 : fight ? -0.12 + Math.sin(time * 18) * 0.08 : Math.sin(time * 2.4 + p.x) * 0.04;
    if (idle) g.bob.position.set(g.tip.x + Math.sin(time * 2 + p.x) * 0.08, g.tip.y - 0.75, g.tip.z + 0.05);
    else g.bob.position.set(p.ox, LEVEL + 0.06 + arc + dive, p.oz);
    if (fight && Math.random() < dt * (p.zieht ? 22 : 7)) this.stage.fx.burst({ x: p.ox, y: LEVEL + 0.05, z: p.oz }, ['#d8f4ff', '#9fe0f0'], { n: 2, speed: 1.4, up: 2.2, size: 0.08, life: 0.55, floor: LEVEL });
    // Schnur in kurzen Stücken: locker hängt sie durch, gespannt wird sie rot.
    const tight = fight ? 0.05 : p.st === 'wurf' ? 0.2 : idle ? 0 : 0.55;
    const a = g.tip.clone();
    const b = new THREE.Vector3();
    const c = new THREE.Color('#ffffff').lerp(new THREE.Color('#ff3a2a'), p.st1);
    for (let k = 0; k < SEG; k++) {
      const u = (k + 1) / SEG;
      b.lerpVectors(g.tip, g.bob.position, u);
      b.y -= Math.sin(u * Math.PI) * tight;
      const len = a.distanceTo(b) || 0.001;
      this.q.setFromUnitVectors(this.up, b.clone().sub(a).normalize());
      this.m.compose(a.clone().add(b).multiplyScalar(0.5), this.q, new THREE.Vector3(1 + p.st1, len, 1 + p.st1));
      this.lines.setMatrixAt(i * SEG + k, this.m);
      this.lines.setColorAt(i * SEG + k, c);
      a.copy(b);
    }
    g.bar.root.visible = fight;
    g.bar.root.position.set(p.x, 3.05, p.z);
    g.bar.set(p.st1, this.cam, p.st1 > 0.66 ? '#ff4d3a' : p.st1 > 0.35 ? '#ffb928' : '#6fdc4b');
    g.mark.visible = p.st === 'ziel' && !this.ended;
    g.mark.position.set(p.x, LEVEL + 0.05, p.z);
    g.mark.rotation.y = p.a;
    g.bucket.position.set(p.x - 0.85, 0, p.z + 0.35);
  }

  private flying(dt: number): void {
    for (const e of [...this.fly]) {
      e.t += dt / 1.05;
      const g = this.gear.get(e.id)!;
      if (e.t < 1) {
        e.o.position.lerpVectors(e.from, e.to, e.t);
        e.o.position.y += Math.sin(e.t * Math.PI) * 3.1;
        e.o.rotation.set(e.t * 9, e.t * 5, 0);
        continue;
      }
      this.fly.splice(this.fly.indexOf(e), 1);
      // Kopfüber in den Eimer, die Schwanzflossen schauen heraus.
      const n = g.pile.length;
      g.bucket.add(e.o);
      e.o.position.set(Math.sin(n * 2.4) * 0.17, 0.52 + n * 0.06, Math.cos(n * 2.4) * 0.17);
      e.o.rotation.set(Math.PI / 2 + Math.sin(n * 1.9) * 0.35, 0, Math.cos(n * 1.3) * 0.4);
      e.o.scale.setScalar(0.62);
      g.pile.push(e.o);
      if (g.pile.length > 9) this.stage.remove(g.pile.shift()!);
      this.stage.fx.burst({ x: g.bucket.position.x, y: 0.6, z: g.bucket.position.z }, ['#d8f4ff'], { n: 8, speed: 1.5, up: 2.5, size: 0.07 });
    }
  }

  private event(e: FairFx, s: FishState): void {
    const { fx } = this.stage;
    const at = { x: e.x ?? 0, y: LEVEL + 0.1, z: e.z ?? 0 };
    const splash = (n: number) => fx.burst(at, ['#ffffff', '#bfeaf5', '#7fd0ee'], { n, speed: 2.4, up: 3.6, size: 0.11, life: 0.8, floor: LEVEL });
    const say = (t: string, c: string, size = 0.055) => fx.word(t, { x: at.x, y: 1.3, z: at.z }, c, size, 1.1);
    if (e.k === 'plopp2') splash(9);
    else if (e.k === 'zuppel') splash(3);
    else if (e.k === 'biss') {
      splash(12);
      say('BISS!', '#ffb928', 0.06);
    } else if (e.k === 'zerrt') splash(14);
    else if (e.k === 'weg') say('Weg ist er …', '#ffffff', 0.04);
    else if (e.k === 'riss') {
      say('RATSCH!', '#ff6a4a', 0.065);
      this.figures.get(e.id!)?.play('treffer', 0.05);
    } else if (e.k === 'geklaut') {
      say('GEKLAUT!', this.hex(e.id), 0.08);
      this.stage.rumble(0.3);
    } else if (e.k === 'gold') fx.word('EIN GOLDFISCH!', { x: 0, y: 3.6, z: 1 }, '#ffd23e', 0.08, 1.8);
    else if (e.k === 'fang' || e.k === 'stiefel') {
      splash(22);
      const p = s.p.find((q) => q.id === e.id);
      if (!p) return;
      const o = fishBody(e.v ?? 0);
      this.group.add(o);
      this.fly.push({ o, from: new THREE.Vector3(at.x, LEVEL, at.z), to: new THREE.Vector3(p.x - 0.85, 0.6, p.z + 0.35), t: 0, id: p.id });
      fx.word(e.k === 'stiefel' ? 'STIEFEL?!' : `+${FISH[e.v ?? 0].kg} kg`, { x: p.x + 0.9, y: 2.2, z: p.z + 0.4 }, e.v === GOLD ? '#ffd23e' : '#ffffff', e.v === GOLD ? 0.09 : 0.06, 1.3);
    }
  }

  tiles(): Tile[] {
    return [{ cam: this.cam }];
  }
}
