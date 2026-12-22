// Bauch-Sumo: eine Holzscheibe über einem riesigen Suppentopf. Wer fällt, landet in der Brühe.

import * as THREE from 'three';
import type { FairFx } from '@krawall/shared';
import { SUMO_RADII } from '../games/sumo';
import type { SumoState } from '../games/sumo';
import { bake, box, horizon, island, painted, tint } from '../stage/build';
import { bunting, crowd, placeTribune, tribune } from '../stage/crowd';
import { flowers, meadow, water } from '../stage/nature';
import { finish } from '../stage/Stage';
import type { Tile } from '../stage/Stage';
import { View, damp, node, setText } from './View';
import type { ViewInit } from './View';

const SOUP = -4.6;
const SIZE = 1.85;

export class SumoView extends View<SumoState> {
  private readonly rings: { mesh: THREE.Group; r: number; fall: number; vy: number }[] = [];
  private readonly soup: THREE.Mesh;
  private readonly dumplings: THREE.Object3D[] = [];
  private readonly food: THREE.Object3D;
  private readonly cam = new THREE.PerspectiveCamera(36, 1, 0.1, 400);
  private readonly fans: THREE.Object3D[] = [];
  private readonly banner = node('div', 'f-ruf', this.hud);
  private readonly spoon = new THREE.Group();
  private readonly rain = new Map<number, { o: THREE.Object3D; mark: THREE.Mesh }>();
  private readonly rings2 = new Map<string, THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>>();
  private zoom = 1;
  private bout = 0;
  private word = 0;

  constructor(init: ViewInit) {
    super(init);
    this.stage.mood({ low: '#f6e3bd', ground: '#e08a4a' });
    this.stage.shadowArea(11);
    const land = island(17, 15, '#93c45e', '#b9825a', 9, 5);
    land.position.y = -7.4;
    const sea = water(new THREE.CircleGeometry(170, 48).rotateX(-Math.PI / 2));
    sea.position.y = -13.5;
    this.group.add(land, sea, horizon(this.stage, 52, -6));

    // Der Topf: aussen Kupfer, innen Emaille.
    const wall = [[8.6, -7.4], [9.2, -7.2], [9.5, -3.6], [9.9, -3.4], [9.9, -3.1], [9.4, -3.0], [9.1, -3.3], [8.9, -6]].map(([x, y]) => new THREE.Vector2(x, y));
    const pot = painted(new THREE.LatheGeometry(wall, 64), '#d9713f', { finish: 'metall' });
    (pot.material as THREE.Material).side = THREE.DoubleSide;
    this.group.add(pot);
    for (const s of [-1, 1]) {
      const handle = painted(new THREE.TorusGeometry(1.1, 0.24, 12, 28, Math.PI), '#7a4a33');
      handle.position.set(s * 9.6, -3.9, 0);
      handle.rotation.set(Math.PI / 2, 0, s > 0 ? -Math.PI / 2 : Math.PI / 2);
      this.group.add(handle);
    }
    const soup = new THREE.CircleGeometry(9.2, 64, 0);
    tint(soup, () => '#f0a63c');
    this.soup = new THREE.Mesh(soup, new THREE.MeshStandardMaterial({ color: '#f0a63c', roughness: 0.18, metalness: 0, emissive: '#d9761f', emissiveIntensity: 0.4 }));
    this.soup.userData.own = true;
    this.soup.rotation.x = -Math.PI / 2;
    this.soup.position.y = SOUP;
    this.soup.receiveShadow = true;
    this.group.add(this.soup);
    for (let i = 0; i < 9; i++) {
      const k = this.stage.prop('knoedel');
      const a = (i / 9) * Math.PI * 2;
      k.position.set(Math.sin(a) * (7.6 + (i % 2) * 0.6), SOUP, Math.cos(a) * (7.6 + (i % 2) * 0.6));
      k.scale.setScalar(1.3);
      this.dumplings.push(k);
      this.group.add(k);
    }
    // Schnittlauch
    for (let i = 0; i < 40; i++) {
      const a = i * 2.4;
      const r = 5.5 + ((i * 37) % 32) / 10;
      const leaf = box(0.09, 0.02, 0.3, i % 3 ? '#4e9a3f' : '#7cc05a', Math.sin(a) * r, SOUP + 0.02, Math.cos(a) * r);
      leaf.rotation.y = i;
      this.group.add(leaf);
    }
    const post = painted(new THREE.CylinderGeometry(0.75, 1.0, 5, 20), '#9a6542');
    post.position.y = -3;
    this.group.add(post);

    // Die Scheibe aus Ringen: Jeder bricht einzeln ab.
    SUMO_RADII.forEach((r, i) => {
      const inner = SUMO_RADII[i + 1] ?? 0;
      const w = [new THREE.Vector2(inner, 0), new THREE.Vector2(r - 0.05, 0), new THREE.Vector2(r, -0.06), new THREE.Vector2(r, -0.4), new THREE.Vector2(inner, -0.4)];
      if (inner > 0) w.push(new THREE.Vector2(inner, 0));
      const geo = new THREE.LatheGeometry(w.reverse(), 60).toNonIndexed();
      const colors = [['#e9b872', '#dba45c'], ['#f6e7c8', '#ecd6ad'], ['#e9b872', '#dba45c'], ['#f6e7c8', '#ecd6ad'], ['#e0603f', '#d2512f'], ['#fff3d8', '#f6e2ba']][i];
      const pos = geo.getAttribute('position');
      const col = new Float32Array(pos.count * 3);
      const c = new THREE.Color();
      for (let t = 0; t < pos.count; t += 3) {
        const mx = (pos.getX(t) + pos.getX(t + 1) + pos.getX(t + 2)) / 3;
        const mz = (pos.getZ(t) + pos.getZ(t + 1) + pos.getZ(t + 2)) / 3;
        c.set(colors[Math.floor(((Math.atan2(mx, mz) + Math.PI) / (Math.PI * 2)) * 30 + 0.01) % 2]);
        for (let k = 0; k < 3; k++) col.set([c.r, c.g, c.b], (t + k) * 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, finish('bemalt'));
      m.castShadow = m.receiveShadow = true;
      m.userData.own = true;
      const g = new THREE.Group();
      g.add(m);
      this.rings.push({ mesh: g, r, fall: 0, vy: 0 });
      this.group.add(g);
    });

    // Publikum am Topfrand.
    for (let i = 0; i < 12; i++) {
      const a = -1.15 + (i / 11) * 2.3 + Math.PI;
      const fan = this.stage.prop(i % 3 === 0 ? 'schaf' : i % 3 === 1 ? 'huhn' : 'gans');
      fan.position.set(Math.sin(a) * 12.4, -7.3, Math.cos(a) * 11.4);
      fan.rotation.y = a + Math.PI;
      fan.scale.setScalar(i % 3 === 0 ? 1.7 : 2);
      this.fans.push(fan);
      this.group.add(fan);
    }
    for (const s of [-1, 1]) {
      const drum = this.stage.prop('trommel');
      drum.position.set(s * 13.4, -7.3, -2.5);
      drum.rotation.y = -s * 0.9;
      drum.scale.setScalar(1.8);
      this.group.add(drum);
    }
    this.group.add(
      this.stage.many('baum', [{ x: -13, y: -7.4, z: -8, s: 1.7 }, { x: 12.6, y: -7.4, z: -8.6, s: 1.9, r: 2 }]),
      this.stage.many('baum_rosa', [{ x: -9, y: -7.4, z: -11.6, s: 1.8 }, { x: 8.4, y: -7.4, z: -11.8, s: 1.6, r: 1 }]),
    );
    // Tribünen hinten und an den Seiten, Wimpel, Wiese
    const t = tribune(9, 5, 3);
    const stands = new THREE.Group();
    const spots = [[0, -14.2, 0], [-11.4, -11.6, 0.55], [11.4, -11.6, -0.55]].flatMap(([x, z, r]) => placeTribune(stands, t, x, -7.4, z, r));
    for (const s of [-1, 1]) {
      stands.add(box(0.28, 9, 0.28, '#8a5a3c', s * 10.6, -3, -9.2), box(0.28, 9, 0.28, '#8a5a3c', s * 15, -3, -4));
      stands.add(bunting(new THREE.Vector3(s * 10.6, 1.3, -9.2), new THREE.Vector3(s * 15, 1.3, -4), 0.7));
      // Laternen am Topfrand
      for (const a of [0.7, 1.35, 2.0]) {
        const lamp = painted(new THREE.SphereGeometry(0.42, 16, 12).scale(1, 1.2, 1), a === 1.35 ? '#ffb928' : '#e5402f');
        lamp.position.set(s * Math.sin(a) * 11.3, -1.2, Math.cos(a) * 11.3);
        stands.add(lamp, box(0.12, 5, 0.12, '#8a5a3c', s * Math.sin(a) * 11.3, -4.2, Math.cos(a) * 11.3), box(0.34, 0.1, 0.34, '#33232e', s * Math.sin(a) * 11.3, -0.66, Math.cos(a) * 11.3));
      }
    }
    stands.add(bunting(new THREE.Vector3(-10.6, 1.3, -9.2), new THREE.Vector3(10.6, 1.3, -9.2), 1.7));
    this.group.add(bake(stands), crowd(spots));
    const clear = (x: number, z: number) => (Math.hypot(x, z) > 11 && (x / 16.4) ** 2 + (z / 14.4) ** 2 < 1 ? -7.4 : false);
    this.group.add(meadow(900, -17, -15, 17, 15, clear));
    this.group.add(flowers([...Array(90)].map((_, i) => ({ x: Math.sin(i * 2.4) * (11.2 + ((i * 7) % 40) / 10), y: -7.4, z: Math.cos(i * 2.4) * (11 + ((i * 5) % 30) / 10) }))));
    // Der Kochlöffel für Durchgang 2
    const wood = '#c98a55';
    const stick = new THREE.Group();
    for (const s of [-1, 1]) {
      const bar = painted(new THREE.CylinderGeometry(0.17, 0.2, 5.2, 14).rotateX(Math.PI / 2), wood);
      bar.position.set(0, 0.36, s * 2.8);
      const bowl = painted(new THREE.SphereGeometry(0.62, 20, 12).scale(0.72, 0.4, 1.25), '#b8733f');
      bowl.position.set(0, 0.36, s * 5.7);
      const band = painted(new THREE.CylinderGeometry(0.215, 0.215, 0.5, 14).rotateX(Math.PI / 2), '#e5402f');
      band.position.set(0, 0.36, s * 3.4);
      stick.add(bar, bowl, band);
    }
    stick.add(painted(new THREE.CylinderGeometry(0.5, 0.6, 0.62, 22), '#e5402f').translateY(0.31), painted(new THREE.SphereGeometry(0.3, 16, 10), '#ffb928').translateY(0.72));
    this.spoon.add(bake(stick));
    this.spoon.visible = false;
    this.group.add(this.spoon);
    this.food = this.stage.prop('knoedel');
    this.food.visible = false;
    this.group.add(this.food);
    for (const id of this.players.keys()) {
      this.figure(id, SIZE).tag();
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1.08, 36, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: this.hex(id), transparent: true, depthWrite: false, toneMapped: false }));
      ring.userData.own = true;
      this.rings2.set(id, ring);
      this.group.add(ring);
    }
  }

  update(s: SumoState, fx: FairFx[], dt: number, time: number): void {
    if (s.bout !== this.bout) {
      this.bout = s.bout;
      this.shout(s.bout === 2 ? 'Durchgang 2: Kochlöffel!' : s.bout === 3 ? 'Durchgang 3: Knödelregen!' : 'Durchgang 1');
      for (const f of this.figures.values()) f.root.rotation.set(0, 0, 0);
    }
    for (const p of s.p) {
      const f = this.figures.get(p.id);
      if (!f) continue;
      f.root.visible = !p.out;
      f.root.position.set(p.x, p.y, p.z);
      f.root.rotation.y = p.a;
      f.root.rotation.z = damp(f.root.rotation.z, 0, 12, dt);
      f.fat = damp(f.fat, 1.5 + (p.fat - 1) * 0.9, 6, dt);
      const v = Math.hypot(p.vx, p.vz);
      const falling = p.y < -0.05;
      if (s.winner === p.id) f.walk(0, 'jubel');
      else if (falling) f.play('jubel');
      else if (p.hit > 0) f.walk(0);
      else f.walk(v);
      f.update(dt);
      f.mouth(falling || p.hit > 0 || p.dash > 0);
      f.root.rotation.x = falling ? Math.min(1.3, -p.y * 0.4) : p.dash > 0 ? 0.42 : p.hit > 0 ? -0.35 : damp(f.root.rotation.x, p.brace ? -0.1 : 0, 12, dt);
      f.body.scale.y = damp(f.body.scale.y, p.brace ? SIZE * 0.86 : SIZE, 14, dt);
      // Ring in Spielerfarbe: wächst beim Aufladen und blitzt, wenn der Stoss voll ist.
      const ring = this.rings2.get(p.id)!;
      ring.visible = !p.out && !falling;
      ring.position.set(p.x, 0.03, p.z);
      ring.scale.setScalar(Math.sqrt(p.fat) * (1 + p.ch * 0.45));
      ring.material.opacity = p.ch > 0 ? 0.95 : 0.5;
      ring.material.color.set(p.ch >= 1 && Math.sin(time * 30) > 0 ? '#ffffff' : this.hex(p.id));
      if (p.tip > 0 && !falling) {
        // Kippeln: rudern mit den Armen, Oberkörper pendelt über die Kante.
        const out = Math.atan2(p.x, p.z) - p.a;
        f.root.rotation.x = Math.cos(out) * p.tip * 0.5 + Math.sin(time * 19) * 0.1;
        f.root.rotation.z = -Math.sin(out) * p.tip * 0.5;
        f.arm('L', [0.9, Math.sin(time * 26) * 0.9, Math.cos(time * 26) * 0.5], 1);
        f.arm('R', [-0.9, Math.sin(time * 26 + 2) * 0.9, Math.cos(time * 26 + 2) * 0.5], 1);
        f.mouth(true);
      } else if (p.y > 0) {
        f.arm('L', [0.9, 0.6, 0], 0.9);
        f.arm('R', [-0.9, 0.6, 0], 0.9);
      } else if (p.ch > 0) {
        f.root.rotation.x = -0.12 - p.ch * 0.22;
        f.root.position.x += Math.sin(time * 60) * 0.03 * p.ch;
        f.body.scale.y = SIZE * (1 - p.ch * 0.12);
        f.arm('L', [0.7, -0.3, -0.8], 0.9);
        f.arm('R', [-0.7, -0.3, -0.8], 0.9);
        if (Math.random() < dt * 22 * p.ch) this.stage.fx.burst({ x: p.x, y: 0.1, z: p.z }, [this.hex(p.id), '#ffffff'], { n: 1, speed: 1.4, up: 1.6, g: 0, size: 0.09, life: 0.4 });
      } else if (p.dash > 0) {
        f.arm('L', [0.8, -0.1, -0.6], 0.9);
        f.arm('R', [-0.8, -0.1, -0.6], 0.9);
        if (Math.random() < dt * 30) this.stage.fx.puff({ x: p.x, y: 0.1, z: p.z }, 1);
      } else if (p.brace) {
        f.arm('L', [0.8, -0.5, 0.45], 0.9, [0.1, -0.6, 0.6]);
        f.arm('R', [-0.8, -0.5, 0.45], 0.9, [-0.1, -0.6, 0.6]);
      }
    }
    for (const r of this.rings) {
      const gone = r.r > s.r + 0.01;
      if (!gone) {
        r.fall = r.vy = 0;
        const shaky = s.warn > 0 && r.r > s.next + 0.01;
        r.mesh.position.set(0, shaky ? Math.sin(time * 42) * 0.035 * s.warn : 0, 0);
        r.mesh.rotation.set(0, 0, shaky ? Math.sin(time * 31) * 0.006 * s.warn : 0);
        r.mesh.visible = true;
      } else {
        r.vy -= 9 * dt;
        r.fall = Math.max(SOUP - 1, r.fall + r.vy * dt);
        r.mesh.position.y = r.fall;
        r.mesh.rotation.z += dt * 0.12;
        r.mesh.visible = r.fall > SOUP - 0.9;
      }
    }
    this.spoon.visible = s.spoon !== null;
    if (s.spoon) {
      this.spoon.rotation.y = s.spoon.a;
      const k = Math.min(1, (s.r + 0.6) / 6.6);
      this.spoon.scale.set(1, 1, k);
    }
    for (const [n, q] of this.rain) {
      if (s.rain.some((k) => k.n === n)) continue;
      this.rain.delete(n);
      this.group.remove(q.o);
      this.stage.remove(q.mark);
      this.group.remove(q.mark);
    }
    for (const k of s.rain) {
      let q = this.rain.get(k.n);
      if (!q) {
        const mark = new THREE.Mesh(new THREE.CircleGeometry(1.25, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#b3201a', transparent: true, depthWrite: false }));
        mark.userData.own = true;
        mark.position.set(k.x, 0.035, k.z);
        const o = this.stage.prop('knoedel');
        o.scale.setScalar(2.7);
        this.rain.set(k.n, (q = { o, mark }));
        this.group.add(o, mark);
      }
      q.o.position.set(k.x, k.y, k.z);
      q.o.rotation.x = time * 5;
      const near = 1 - Math.min(1, k.y / 13);
      q.mark.scale.setScalar(0.35 + near * 0.65);
      (q.mark.material as THREE.MeshBasicMaterial).opacity = 0.18 + near * 0.4;
    }
    this.food.visible = s.food !== null;
    if (s.food) {
      this.food.position.set(s.food.x, 0.05 + Math.abs(Math.sin(time * 4)) * 0.18, s.food.z);
      this.food.rotation.y = time * 2;
    }
    this.dumplings.forEach((k, i) => {
      k.position.y = SOUP - 0.15 + Math.sin(time * 1.3 + i) * 0.1;
      k.rotation.y = time * 0.2 + i;
    });
    this.soup.position.y = SOUP + Math.sin(time * 1.1) * 0.05;
    const excited = s.phase === 'pause' ? 2.2 : 1;
    this.fans.forEach((q, i) => (q.position.y = -7.3 + Math.abs(Math.sin(time * (4 + (i % 3)) * (excited > 1 ? 1.6 : 1) + i)) * 0.28 * excited));

    for (const e of fx) this.event(e);
    this.word -= dt;
    this.banner.classList.toggle('an', this.word > 0);
    this.score(s.p.map((p) => ({ id: p.id, text: String(p.pts), off: p.out })));

    const aim = s.phase === 'pause' ? 0.8 : 0.72 + (s.r / SUMO_RADII[0]) * 0.28;
    this.zoom = damp(this.zoom, aim, 1.5, dt);
    // Schmale Fenster brauchen mehr Abstand, damit die ganze Scheibe aufs Bild passt.
    const wide = Math.max(1, 1.55 / this.cam.aspect);
    this.cam.position.set(Math.sin(time * 0.13) * 1.2, 12.6 * this.zoom * wide, 17 * this.zoom * wide);
    this.cam.lookAt(0, 0.75 * this.zoom, 0);
  }

  private shout(text: string): void {
    setText(this.banner, text);
    this.word = 1.3;
  }

  private event(e: FairFx): void {
    const at = { x: e.x ?? 0, y: e.y ?? 0, z: e.z ?? 0 };
    const { fx } = this.stage;
    switch (e.k) {
      case 'gong':
        this.shout('Hakkeldey!');
        break;
      case 'bumm':
        if ((e.v ?? 0) > 5) {
          if ((e.v ?? 0) > 10) fx.word('WUMMS!', { ...at, y: 3.4 }, '#ffb928', 0.055, 0.6);
          this.stage.rumble(Math.min(0.8, (e.v ?? 0) / 16));
        }
        fx.burst(at, ['#fff6e4', '#ffb928'], { n: 7, speed: 3, size: 0.09 });
        break;
      case 'konter':
        fx.word('KONTER!', { ...at, y: 3.6 }, '#7fdcff', 0.075, 0.9);
        fx.burst(at, ['#ffffff', '#7fdcff'], { n: 26, speed: 5, up: 2, size: 0.12 });
        this.stage.rumble(0.6);
        break;
      case 'loeffel':
        fx.word('KLONK!', { ...at, y: 3 }, '#ffb928', 0.06, 0.7);
        fx.burst(at, ['#ffffff', '#c98a55'], { n: 12, speed: 3.5, size: 0.1 });
        this.stage.rumble(0.35);
        break;
      case 'knack':
        fx.word('KNACK!', { ...at, y: 2.4 }, '#c98a55', 0.07);
        fx.burst(at, ['#c98a55', '#b8733f', '#e5402f'], { n: 40, speed: 5, up: 5, size: 0.22, life: 1.2 });
        break;
      case 'knoedel':
        fx.burst(at, ['#f3dfb4', '#fff6e4', '#e8c98a'], { n: 24, speed: 4.5, up: 4, size: 0.15 });
        fx.puff(at, 6, 0.3);
        this.stage.rumble(0.45);
        break;
      case 'kippel':
        fx.word('WUAAH!', { ...at, y: 3.6 }, '#ffffff', 0.045, 0.6);
        break;
      case 'platsch':
        fx.burst({ ...at, y: SOUP }, ['#f0a63c', '#ffd27a', '#e58a2a'], { n: 34, speed: 3.4, up: 8, size: 0.2, life: 1.3, floor: SOUP });
        fx.word('PLATSCH!', { ...at, y: SOUP + 2 }, '#ffd27a', 0.085, 1.2);
        this.stage.rumble(0.4);
        break;
      case 'mampf':
        fx.word('MAMPF!', { ...at, y: 3.2 }, '#ffffff', 0.045, 0.6);
        fx.burst({ ...at, y: 1 }, ['#f3dfb4'], { n: 9, size: 0.08 });
        break;
      case 'bruch':
        this.stage.rumble(0.7);
        for (let i = 0; i < 16; i++) fx.puff({ x: Math.sin(i * 0.39) * (e.v ?? 5), y: -0.2, z: Math.cos(i * 0.39) * (e.v ?? 5) }, 2, 0.3);
        break;
      case 'sieg':
        this.shout(e.id ? `${this.name(e.id)} steht noch!` : 'Alle in der Suppe!');
        this.word = 2.3;
        if (e.id) fx.burst({ ...at, y: 2.4 }, ['#e5402f', '#ffb928', '#2b78d8', '#3f9b3c', '#f2649b'], { n: 40, speed: 3.5, up: 6, size: 0.11, life: 1.8, g: 6 });
        break;
    }
  }

  tiles(): Tile[] {
    return [{ cam: this.cam }];
  }
}
