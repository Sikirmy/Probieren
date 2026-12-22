// Bauch-Sumo: eine Holzscheibe über einem riesigen Suppentopf. Wer fällt, landet in der Brühe.

import * as THREE from 'three';
import type { FairFx } from '@krawall/shared';
import { SUMO_RADII } from '../games/sumo';
import type { SumoState } from '../games/sumo';
import { box, horizon, island, painted, tint } from '../stage/build';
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
  private zoom = 1;
  private bout = 0;
  private word = 0;

  constructor(init: ViewInit) {
    super(init);
    this.stage.mood({ low: '#f6e3bd', ground: '#e08a4a' });
    this.stage.shadowArea(11);
    const land = island(17, 15, '#93c45e', '#b9825a', 9, 5);
    land.position.y = -7.4;
    this.group.add(land, horizon(this.stage, 52, -6));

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
    this.soup = new THREE.Mesh(soup, new THREE.MeshStandardMaterial({ color: '#f0a63c', roughness: 0.18, metalness: 0 }));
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
    this.food = this.stage.prop('knoedel');
    this.food.visible = false;
    this.group.add(this.food);
    for (const id of this.players.keys()) this.figure(id, SIZE).tag();
  }

  update(s: SumoState, fx: FairFx[], dt: number, time: number): void {
    if (s.bout !== this.bout) {
      this.bout = s.bout;
      this.shout(`Durchgang ${s.bout}`);
      for (const f of this.figures.values()) f.root.rotation.set(0, 0, 0);
    }
    for (const p of s.p) {
      const f = this.figures.get(p.id);
      if (!f) continue;
      f.root.visible = !p.out;
      f.root.position.set(p.x, p.y, p.z);
      f.root.rotation.y = p.a;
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
      if (p.dash > 0) {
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
          fx.word((e.v ?? 0) > 10 ? 'WUMMS!' : 'BOING!', { ...at, y: 1.7 }, (e.v ?? 0) > 10 ? '#ffb928' : '#ffffff', (e.v ?? 0) > 10 ? 0.09 : 0.06);
          this.stage.rumble(Math.min(0.8, (e.v ?? 0) / 16));
        }
        fx.burst(at, ['#fff6e4', '#ffb928'], { n: 7, speed: 3, size: 0.09 });
        break;
      case 'platsch':
        fx.burst({ ...at, y: SOUP }, ['#f0a63c', '#ffd27a', '#e58a2a'], { n: 34, speed: 3.4, up: 8, size: 0.2, life: 1.3, floor: SOUP });
        fx.word('PLATSCH!', { ...at, y: SOUP + 2 }, '#ffd27a', 0.085, 1.2);
        this.stage.rumble(0.4);
        break;
      case 'mampf':
        fx.word('MAMPF!', { ...at, y: 2.2 }, '#ffffff', 0.06);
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
