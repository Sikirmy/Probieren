// Dach-Rennen: die Altstadt von oben. Jede Kachel folgt ihrer Figur; unten liegen Gassen mit Marktständen und Heuwagen.

import * as THREE from 'three';
import { mulberry32 } from '@krawall/shared';
import type { FairFx, PlayerId } from '@krawall/shared';
import type { RoofState, Runner } from '../games/dach';
import { ROPE, course, roofX, swing } from '../games/roofs';
import type { Course, Roof } from '../games/roofs';
import { bake, box, clouds, painted, ring } from '../stage/build';
import { bunting, crowd } from '../stage/crowd';
import { worldMat } from '../stage/racetrack';
import type { Spot, Tile } from '../stage/Stage';
import { act } from './act';
import { View, damp, node, setText } from './View';
import type { ViewInit } from './View';

const STREET = -13;
const PLASTER = ['#f4c79a', '#f1b3a0', '#f7dca6', '#cfe0cf', '#bcd8e2', '#f3cfc6'];
const TILES = ['#cf6240', '#b8573a', '#d9774a'];

/** Dachziegel: Reihen quer, versetzt, mit hellen Kanten. */
const tiled = (tone: [number, number, number], key: string) => worldMat(`
  vec3 n=normalize(vN); float hang=vW.z*${key === 'quer' ? '0.' : '1.'}+vW.x*${key === 'quer' ? '1.' : '0.'}; float quer=vW.z+vW.x-hang;
  float k=noise3(vW*6.); vec3 c;
  if(n.y>.35){ float r=hang/.42; float v=quer/.36+step(.5,fract(r*.5))*.5; vec2 f=vec2(fract(v),fract(r)); vec2 id=vec2(floor(v),floor(r));
    c=mix(vec3(${tone.join(',')})*.72,vec3(${tone.join(',')})*1.16,hash3(vec3(id,1.)));
    c*=mix(.55,1.,smoothstep(.0,.16,f.y))*mix(.75,1.,smoothstep(.0,.1,min(f.x,1.-f.x)))*(.85+.3*k); }
  else c=vec3(.93,.86,.74)*(.85+.2*k);
  diffuseColor.rgb=c;`, `ziegel${key}${tone.join()}`, 0.85);

/** Kopfsteinpflaster der Gassen. */
const cobble = () => worldMat(`
  vec2 q=vW.xz*.9; q.x+=step(.5,fract(q.y*.5))*.5; vec2 f=fract(q)-.5; vec2 id=floor(q);
  float s=smoothstep(.5,.36,max(abs(f.x),abs(f.y))+.1*dot(f,f));
  vec3 c=mix(vec3(.36,.27,.22),mix(vec3(.62,.50,.40),vec3(.80,.68,.54),hash3(vec3(id,2.))),s);
  diffuseColor.rgb=c*(.82+.36*noise3(vec3(vW.x*.12,3.,vW.z*.12)));`, 'gasse');

const withBahn = (geo: THREE.BufferGeometry): THREE.BufferGeometry => geo.setAttribute('bahn', new THREE.BufferAttribute(new Float32Array(geo.getAttribute('position').count * 3), 3));

interface Seat {
  id: PlayerId;
  cam: THREE.PerspectiveCamera;
  y: number;
  x: number;
  shadow: THREE.Vector3;
  place: HTMLElement;
  way: HTMLElement;
  speed: HTMLElement;
  note: HTMLElement;
  call: number;
}

export class DachView extends View<RoofState> {
  private seats: Seat[] = [];
  private way!: Course;
  private map: Map<PlayerId, HTMLElement> | null = null;
  private readonly movers: { r: Roof; o: THREE.Object3D }[] = [];
  private readonly spins: { i: number; o: THREE.Object3D }[] = [];
  private readonly awnings = new Map<number, { o: THREE.Object3D; k: number }>();
  private readonly chilis: THREE.Object3D[] = [];
  private readonly rings = new Map<PlayerId, THREE.Mesh>();
  private readonly pigeons: { o: THREE.Object3D; home: THREE.Vector3; up: number }[] = [];
  private readonly banner = node('div', 'f-ruf', this.hud);
  private readonly over = new THREE.PerspectiveCamera(50, 1, 0.1, 500);
  private readonly overAt = new THREE.Vector3();
  /** Häuserblöcke: Weit vorn verschluckt sie der Dunst, dann werden sie gar nicht erst gezeichnet. */
  private readonly blocks: { z: number; o: THREE.Object3D }[] = [];
  private word = 0;

  constructor(init: ViewInit) {
    super(init);
    this.stage.mood({ top: '#3a8fd0', mid: '#a7dcee', low: '#ffe2b8', ground: '#d99a6a', fog: ['#f0e2cc', 50, 190] });
    this.stage.shadowArea(20);
  }

  // ── Stadt bauen ──

  private build(s: RoofState): void {
    this.way = course(s.seed);
    const { roofs, traps, chili, finish } = this.way;
    const rnd = mulberry32(s.seed + 5);
    const chunks = new Map<number, THREE.Group>();
    const chunk = (z: number) => {
      const k = Math.round(z / 40);
      let g = chunks.get(k);
      if (!g) chunks.set(k, (g = new THREE.Group()));
      return g;
    };
    const mats = [tiled([0.72, 0.3, 0.19], 'laengs'), tiled([0.6, 0.36, 0.2], 'laengs'), tiled([0.72, 0.3, 0.19], 'quer')];
    const top = (w: number, h: number, d: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(withBahn(new THREE.BoxGeometry(w, h, d)), mat);
      m.castShadow = m.receiveShadow = true;
      m.userData.own = true;
      return m;
    };
    for (const r of roofs) {
      const g = chunk(r.z);
      const tone = PLASTER[r.n % PLASTER.length];
      if (r.k === 'kran') {
        const o = new THREE.Group();
        o.add(box(r.w * 2, 0.24, r.l * 2, '#c98a55', 0, -0.12, 0));
        for (let i = 0; i < 5; i++) o.add(box(r.w * 2 + 0.06, 0.06, 0.1, '#8a5a3c', 0, 0.01, -r.l + 0.4 + (i * (r.l * 2 - 0.8)) / 4));
        for (const x of [-1, 1]) for (const z of [-1, 1]) {
          const rope = painted(new THREE.CylinderGeometry(0.05, 0.05, 7, 6), '#e9d3a4');
          rope.position.set(x * (r.w - 0.15) * 0.55, 3.35, z * (r.l - 0.15) * 0.55);
          rope.rotation.set(-z * 0.27, 0, x * 0.23);
          o.add(rope);
        }
        o.add(painted(new THREE.SphereGeometry(0.4, 16, 12), '#d9a53a', { finish: 'metall' }).translateY(6.8));
        const all = bake(o);
        this.group.add(all);
        this.movers.push({ r, o: all });
        // Ausleger des Krans quer darüber
        g.add(box(r.amp * 2 + 4, 0.4, 0.4, '#e5402f', r.x, r.y + 7.4, r.z), box(0.6, r.y + 7.6 - STREET, 0.6, '#c9402f', r.x + r.amp + 2.4, (r.y + 7.6 + STREET) / 2, r.z));
        continue;
      }
      if (r.k === 'brett') {
        g.add(box(r.w * 2, 0.16, r.l * 2, '#d9a06a', r.x, r.y - 0.08, r.z));
        for (let i = 0; i < 9; i++) g.add(box(r.w * 2 + 0.02, 0.03, 0.07, '#9a6542', r.x, r.y + 0.01, r.z - r.l + 0.5 + (i * (r.l * 2 - 1)) / 8));
        for (const z of [-1, 1]) g.add(box(0.3, r.y - STREET, 0.3, '#8a5a3c', r.x, (r.y + STREET) / 2 - 0.1, r.z + z * (r.l - 0.6)));
        continue;
      }
      if (r.k === 'markise') {
        const o = new THREE.Group();
        const n = 9;
        for (let i = 0; i < n; i++) {
          const w = (r.w * 2) / n;
          const c = i % 2 ? '#fff6e4' : '#e5402f';
          o.add(box(w, 0.14, r.l * 2, c, -r.w + w * (i + 0.5), -0.07, 0), box(w, 0.42, 0.06, c, -r.w + w * (i + 0.5), -0.3, r.l), box(w, 0.42, 0.06, c, -r.w + w * (i + 0.5), -0.3, -r.l));
        }
        const all = bake(o);
        all.position.set(r.x, r.y, r.z);
        this.group.add(all);
        this.awnings.set(r.n, { o: all, k: 0 });
        for (const x of [-1, 1]) for (const z of [-1, 1]) g.add(box(0.16, r.y - STREET, 0.16, '#fff0d2', r.x + x * (r.w - 0.2), (r.y + STREET) / 2 - 0.2, r.z + z * (r.l - 0.2)));
        continue;
      }
      // Hauswände bis hinunter zur Gasse
      const base = r.k === 'rutsche' ? r.y - r.drop : r.y;
      const wall = base - 0.35 - STREET;
      const [w, d] = [r.w * 2 - 0.5, r.l * 2 - 0.5];
      g.add(box(w, wall, d, tone, r.x, STREET + wall / 2, r.z), box(w + 0.14, 0.22, d + 0.14, '#8a5a3c', r.x, STREET + wall - 2.6, r.z));
      for (const z of [-1, 1]) this.windows(g, r.x, STREET, r.z + (z * d) / 2, w, wall, 0, z);
      for (const x of [-1, 1]) this.windows(g, r.x + (x * w) / 2, STREET, r.z, d, wall, Math.PI / 2, x);
      if (r.k === 'giebel' || r.k === 'rutsche') {
        const shape = r.k === 'giebel'
          ? [[-r.w, 0], [r.w, 0], [0, r.w * 0.5]]
          : [[-r.l, 0], [r.l, 0], [r.l, r.drop]];
        const geo = new THREE.ExtrudeGeometry(new THREE.Shape(shape.map(([x, y]) => new THREE.Vector2(x, y))), { depth: r.k === 'giebel' ? r.l * 2 : r.w * 2, bevelEnabled: false });
        geo.translate(0, 0, r.k === 'giebel' ? -r.l : -r.w);
        if (r.k === 'rutsche') geo.rotateY(-Math.PI / 2);
        const m = new THREE.Mesh(withBahn(geo), mats[r.k === 'giebel' ? 2 : r.n % 2]);
        m.position.set(r.x, base, r.z);
        m.castShadow = m.receiveShadow = true;
        m.userData.own = true;
        this.group.add(m);
        g.add(box(r.w * 2, 0.35, r.l * 2, '#9a5a3c', r.x, base - 0.175, r.z));
        if (r.k === 'giebel') g.add(painted(new THREE.CylinderGeometry(0.16, 0.16, r.l * 2, 10).rotateX(Math.PI / 2), '#e08a5a').translateX(r.x).translateY(r.y + r.w * 0.5 - 0.04).translateZ(r.z));
        else for (const x of [-1, 1]) {
          const rail = box(0.16, 0.3, Math.hypot(r.l * 2, r.drop), '#fff0d2', r.x + x * (r.w + 0.05), base + r.drop / 2 + 0.1, r.z);
          rail.rotation.x = -Math.atan2(r.drop, r.l * 2);
          g.add(rail);
        }
        continue;
      }
      const m = top(r.w * 2, 0.4, r.l * 2, mats[r.n % 2]);
      m.position.set(r.x, r.y - 0.2, r.z);
      this.group.add(m);
      // Helle Kante vorn und hinten: Hier heisst es springen!
      for (const z of [-1, 1]) g.add(box(r.w * 2 + 0.1, 0.12, 0.3, z < 0 ? '#ffd35a' : '#fff0d2', r.x, r.y - 0.02, r.z + z * (r.l - 0.12)));
      for (const x of [-1, 1]) g.add(box(0.2, 0.14, r.l * 2, '#fff0d2', r.x + x * (r.w - 0.06), r.y - 0.02, r.z));
      if (r.n > 0 && r.l > 3 && rnd() < 0.7) for (let i = 0; i < 3; i++) this.pigeon(r.x + (rnd() - 0.5) * r.w, r.y, r.z + (rnd() - 0.5) * r.l);
    }
    traps.forEach((q, i) => {
      const g = chunk(q.z);
      if (q.k === 'kamin') {
        g.add(box(q.r * 1.7, 1.9, q.r * 1.7, '#b5654a', q.x, q.y + 0.95, q.z), box(q.r * 2, 0.24, q.r * 2, '#8a4a36', q.x, q.y + 1.95, q.z), painted(new THREE.CylinderGeometry(0.2, 0.26, 0.5, 12), '#d9774a').translateX(q.x).translateY(q.y + 2.3).translateZ(q.z));
        return;
      }
      const o = new THREE.Group();
      if (q.k === 'hahn') {
        const gold = (geo: THREE.BufferGeometry, c = '#e0a92e') => painted(geo, c, { finish: 'metall' });
        for (const s of [-1, 1]) {
          o.add(painted(new THREE.CylinderGeometry(0.16, 0.16, q.r - 0.2, 12).rotateX(Math.PI / 2), s > 0 ? '#e5402f' : '#fff0d2').translateY(0.42).translateZ((s * q.r) / 2));
          o.add(gold(new THREE.ConeGeometry(0.34, 0.6, 4).rotateX((s * Math.PI) / 2)).translateY(0.42).translateZ(s * (q.r - 0.1)));
        }
        o.add(gold(new THREE.CylinderGeometry(0.14, 0.3, 2, 14)).translateY(1), gold(new THREE.SphereGeometry(0.34, 16, 12)).translateY(0.42));
        const cock = gold(new THREE.SphereGeometry(0.42, 16, 12).scale(0.45, 0.8, 1.1));
        cock.position.y = 2.4;
        o.add(cock, gold(new THREE.ConeGeometry(0.34, 0.9, 5).rotateX(-0.9).scale(0.4, 1, 1), '#c98a1e').translateY(2.75).translateZ(-0.5), painted(new THREE.SphereGeometry(0.17, 12, 9).scale(0.5, 1, 1.4), '#e5402f').translateY(2.95).translateZ(0.42));
      } else {
        // Wurst am Seil, gedreht um den Aufhängepunkt
        const sausage = painted(new THREE.CapsuleGeometry(0.6, 1, 10, 22), '#b5482f');
        sausage.position.y = -ROPE;
        o.add(sausage, painted(new THREE.TorusGeometry(0.2, 0.06, 8, 14), '#f3e3bd').translateY(-ROPE + 1.14), painted(new THREE.CylinderGeometry(0.05, 0.05, ROPE - 1.1, 6), '#f3e3bd').translateY(-(ROPE - 1.1) / 2));
        for (const y of [-0.35, 0.05, 0.45]) o.add(painted(new THREE.TorusGeometry(0.605, 0.035, 6, 24).rotateX(Math.PI / 2 + 0.25), '#8f3421').translateY(-ROPE + y));
        for (const s of [-1, 1]) g.add(box(0.26, ROPE + 1.6, 0.26, '#8a5a3c', q.x + s * 3.5, q.y + (ROPE + 1.6) / 2 - 0.4, q.z));
        g.add(box(7.4, 0.28, 0.3, '#9a6542', q.x, q.y + 1 + ROPE + 0.1, q.z));
      }
      const all = bake(o);
      all.position.set(q.x, q.y + (q.k === 'wurst' ? 1 + ROPE : 0), q.z);
      this.spins.push({ i, o: all });
      this.group.add(all);
    });
    for (const c of chili) {
      const o = new THREE.Group();
      // Krumme Schote: Kugeln, die nach unten schmaler werden
      for (let k = 0; k < 9; k++) o.add(painted(new THREE.SphereGeometry(0.15 * (1 - (k / 9) ** 2 * 0.85), 14, 10), '#e0261c').translateX(Math.sin(k * 0.22) * 0.12).translateY(0.24 - k * 0.075));
      o.add(painted(new THREE.SphereGeometry(0.12, 12, 8).scale(1, 0.5, 1), '#3f9b3c').translateY(0.36), painted(new THREE.CylinderGeometry(0.025, 0.035, 0.2, 7), '#3f9b3c').translateY(0.46));
      o.position.set(c.x, c.y, c.z);
      o.scale.setScalar(2.1);
      this.chilis.push(o);
      this.group.add(o);
    }
    // Häuser links und rechts der Strecke, damit man in Gassen schaut
    const far = finish - 30;
    const spots: Spot[] = [];
    for (let z = 16; z > far; z -= 9.5) {
      const near = roofs.filter((r) => Math.abs(r.z - z) < r.l + 9);
      const mid = near.length ? near.reduce((a, r) => a + r.x, 0) / near.length : 0;
      for (const side of [-1, 1]) {
        for (const row of [0, 1]) {
          const w = 7 + rnd() * 2.5;
          const h = 8.6 + rnd() * 3.4 + row * 1.6;
          const x = mid + side * (15 + row * 11 + rnd() * 2);
          const g = chunk(z);
          const tone = PLASTER[Math.floor(rnd() * PLASTER.length)];
          g.add(box(w, h, 8.4, tone, x, STREET + h / 2, z));
          const rise = w * 0.42;
          const gable = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-w / 2 - 0.4, 0), new THREE.Vector2(w / 2 + 0.4, 0), new THREE.Vector2(0, rise)]), { depth: 9, bevelEnabled: false });
          const roof = painted(gable, TILES[Math.floor(rnd() * 3)]);
          roof.position.set(x, STREET + h, z - 4.5);
          g.add(roof);
          if (row === 0) this.windows(g, x - (side * w) / 2, STREET, z, 8.4, h, Math.PI / 2, -side);
          if (rnd() < 0.5) g.add(box(0.8, 1.7, 0.8, '#b5654a', x + w * 0.22, STREET + h + rise * 0.7, z + 1.5));
        }
      }
      // Leute und Heuwagen in der Gasse
      for (let i = 0; i < 5; i++) spots.push({ x: mid + (rnd() - 0.5) * 17, y: STREET, z: z + (rnd() - 0.5) * 8, r: rnd() * 6, s: 1.2 });
      if (rnd() < 0.8) {
        const g = chunk(z);
        const [x, zz] = [mid + (rnd() - 0.5) * 9, z - 4.7];
        g.add(box(2.2, 0.7, 3.2, '#9a6542', x, STREET + 1, zz), painted(new THREE.SphereGeometry(1.3, 14, 9).scale(0.9, 0.6, 1.25), '#e9c25a').translateX(x).translateY(STREET + 1.5).translateZ(zz));
        for (const a of [-1, 1]) for (const b of [-1, 1]) g.add(painted(new THREE.CylinderGeometry(0.55, 0.55, 0.16, 16).rotateZ(Math.PI / 2), '#7a4a33').translateX(x + a * 1.2).translateY(STREET + 0.55).translateZ(zz + b));
      }
    }
    const street = new THREE.Mesh(withBahn(new THREE.PlaneGeometry(130, -far + 120).rotateX(-Math.PI / 2)), cobble());
    street.position.set(0, STREET, far / 2 + 10);
    street.receiveShadow = true;
    street.userData.own = true;
    this.group.add(street, crowd(spots, 3));
    // Ziel: Torbogen, Teppich, Fahnen und jubelnde Leute
    const end = roofs[roofs.length - 1];
    const g = chunk(end.z);
    const zf = finish;
    for (const x of [-1, 1]) g.add(box(0.5, 5, 0.5, '#8a5a3c', end.x + x * 4.6, end.y + 2.5, zf), painted(new THREE.SphereGeometry(0.45, 16, 12), '#ffb928').translateX(end.x + x * 4.6).translateY(end.y + 5.3).translateZ(zf));
    for (let i = 0; i < 12; i++) for (const j of [0, 1]) g.add(box(0.78, 0.6, 0.3, (i + j) % 2 ? '#33232e' : '#fffaf0', end.x - 4.3 + i * 0.78, end.y + 4 + j * 0.6, zf));
    for (let i = 0; i < 14; i++) for (const j of [0, 1]) g.add(box(0.72, 0.03, 0.72, (i + j) % 2 ? '#33232e' : '#fffaf0', end.x - 4.68 + i * 0.72, end.y + 0.02, zf - 0.36 + j * 0.72));
    g.add(bunting(new THREE.Vector3(end.x - 4.6, end.y + 4.8, zf), new THREE.Vector3(end.x - 5, end.y + 4, end.z - 8), 0.6), bunting(new THREE.Vector3(end.x + 4.6, end.y + 4.8, zf), new THREE.Vector3(end.x + 5, end.y + 4, end.z - 8), 0.6));
    const fans: Spot[] = [];
    for (let i = 0; i < 24; i++) fans.push({ x: end.x - 5 + (i % 12) * 0.9, y: end.y, z: end.z - 7 - Math.floor(i / 12) * 0.9, s: 1.15, r: Math.sin(i) * 0.3 });
    this.group.add(crowd(fans, 8));
    for (const [k, c] of chunks) {
      const o = bake(c);
      this.blocks.push({ z: k * 40, o });
      this.group.add(o);
    }
    const sky: [number, number, number, number][] = [];
    for (let z = 40; z > far - 80; z -= 34) sky.push([-60 - rnd() * 30, 22 + rnd() * 14, z, 4 + rnd() * 3], [60 + rnd() * 30, 22 + rnd() * 14, z - 15, 4 + rnd() * 3]);
    sky.push([-20, 26, far - 90, 8], [30, 32, far - 100, 9]);
    this.group.add(clouds(sky));

    for (const p of s.p) {
      this.figure(p.id, 1.18).tag(true, false, 0.85);
      const r = ring(0.5, 0.66, this.hex(p.id), 0.85);
      this.rings.set(p.id, r);
      this.group.add(r);
    }
    this.hudFor(s);
  }

  private windows(g: THREE.Group, x: number, y: number, z: number, w: number, h: number, turn: number, out: number): void {
    const n = Math.max(1, Math.floor(w / 2.6));
    for (let i = 0; i < n; i++) {
      for (let k = h - 1.9; k > 3; k -= 3) {
        const u = ((i + 0.5) / n - 0.5) * w;
        const put = (bw: number, bh: number, bd: number, c: string, dy: number, off: number) => g.add(turn ? box(bd, bh, bw, c, x + out * off, y + k + dy, z + u) : box(bw, bh, bd, c, x + u, y + k + dy, z + out * off));
        put(1.05, 1.35, 0.08, '#fff6e4', 0, 0.03);
        put(0.78, 1.08, 0.08, '#5c95ad', 0, 0.05);
        put(1.2, 0.2, 0.3, '#c65b3b', -0.74, 0.12);
        put(1.08, 0.18, 0.22, '#ee7ba0', -0.58, 0.13);
      }
    }
  }

  private pigeon(x: number, y: number, z: number): void {
    const o = new THREE.Group();
    o.add(painted(new THREE.SphereGeometry(0.17, 12, 9).scale(0.8, 0.8, 1.3), '#9aa3b8').translateY(0.2), painted(new THREE.SphereGeometry(0.1, 10, 8), '#7a86a3').translateY(0.4).translateZ(0.16), painted(new THREE.ConeGeometry(0.035, 0.1, 5).rotateX(Math.PI / 2), '#f2a81d').translateY(0.39).translateZ(0.28));
    const b = bake(o);
    b.position.set(x, y, z);
    b.rotation.y = x * 7;
    this.group.add(b);
    this.pigeons.push({ o: b, home: b.position.clone(), up: 0 });
  }

  private hudFor(s: RoofState): void {
    const ids = this.owners(s.p[0].id);
    const nodes = this.tileHud(ids.length === 3 ? 4 : ids.length);
    this.seats = ids.map((id, i) => {
      const t = nodes[i];
      t.style.setProperty('--c', this.hex(id));
      if (ids.length > 1) node('div', 'f-wer', t, this.name(id));
      return {
        id, cam: new THREE.PerspectiveCamera(60, 1, 0.1, 500), y: NaN, x: 0, shadow: new THREE.Vector3(), call: 0,
        speed: node('div', 'f-tempo', t), place: node('div', 'f-platz', t), way: node('div', 'f-umlauf', t), note: node('div', 'f-ruf klein', t),
      };
    });
    const strip = node('div', 'f-strecke', this.hud);
    this.map = new Map();
    for (const p of s.p) {
      const d = node('i', this.local.includes(p.id) ? 'ich' : '', strip);
      d.style.setProperty('--c', this.hex(p.id));
      this.map.set(p.id, d);
    }
  }

  // ── Bild für Bild ──

  update(s: RoofState, fx: FairFx[], dt: number, time: number): void {
    if (!this.map) this.build(s);
    for (const m of this.movers) m.o.position.set(roofX(m.r, s.t), m.r.y, m.r.z);
    for (const q of this.spins) {
      const t = this.way.traps[q.i];
      if (t.k === 'hahn') q.o.rotation.y = swing(t, s.t);
      else q.o.rotation.z = swing(t, s.t);
    }
    for (const a of this.awnings.values()) {
      a.k = damp(a.k, 0, 4, dt);
      a.o.scale.y = 1 + Math.sin(time * 26) * a.k * 1.6;
      a.o.scale.x = 1 - a.k * 0.05;
    }
    this.chilis.forEach((o, i) => {
      o.visible = !s.eaten.includes(i);
      o.rotation.y = time * 2 + i;
      o.position.y = this.way.chili[i].y + Math.sin(time * 3 + i) * 0.14;
    });
    for (const p of s.p) this.run(p, dt, time);
    for (const q of this.pigeons) {
      // Tauben flattern auf, wenn jemand kommt, und landen später wieder.
      const scare = s.p.some((p) => p.gone <= 0 && Math.abs(p.z - q.home.z) < 2.4 && Math.abs(p.x - q.home.x) < 2.4);
      q.up = scare ? Math.max(q.up, 0.01) : q.up;
      if (q.up > 0) q.up += dt;
      if (q.up > 7) q.up = 0;
      const u = q.up > 3.5 ? 7 - q.up : q.up;
      q.o.position.set(q.home.x + Math.sin(q.home.z * 9 + q.up) * u * 1.6, q.home.y + u * 2.4 + (u > 0 ? Math.sin(time * 34) * 0.07 : 0), q.home.z - u * 0.8);
      q.o.rotation.z = u > 0 ? Math.sin(time * 34) * 0.4 : 0;
    }
    for (const e of fx) this.event(e);
    for (const t of this.seats) {
      const p = s.p.find((q) => q.id === t.id);
      if (p) this.follow(t, p, dt);
    }
    const lead = [...s.p].sort((a, b) => a.place - b.place)[0];
    this.overAt.set(lead.x, lead.y, lead.z);
    this.over.position.set(damp(this.over.position.x, lead.x + 9, 3, dt), damp(this.over.position.y, lead.y + 7, 3, dt), damp(this.over.position.z, lead.z + 6, 3, dt));
    this.over.lookAt(lead.x, lead.y + 1, lead.z - 2);
    const eyes = [...this.seats.map((t) => t.cam.position.z), lead.z];
    for (const b of this.blocks) b.o.visible = eyes.some((z) => b.z < z + 40 && b.z > z - 165);
    for (const p of s.p) this.map!.get(p.id)!.style.setProperty('--w', String(Math.min(1, Math.max(0, p.z / this.way.finish))));
    this.word -= dt;
    if (s.left > 0 && s.left < 20) {
      setText(this.banner, s.left <= 10.5 ? `Noch ${Math.ceil(s.left)}!` : 'Jemand ist im Ziel!');
      this.word = Math.max(this.word, 0.1);
    }
    this.banner.classList.toggle('an', this.word > 0 && s.left < 19.9);
  }

  private run(p: Runner, dt: number, time: number): void {
    const f = this.figures.get(p.id)!;
    f.root.visible = p.gone <= 0;
    act(f, p, dt, time, { win: p.fin > 0, air: !p.ground });
    if (!p.ground && p.y < this.way.roofs[p.roof].y - 2) {
      // Im freien Fall: rudern!
      f.arm('L', [0.8, Math.sin(time * 28), Math.cos(time * 28)], 1);
      f.arm('R', [-0.8, Math.sin(time * 28 + 2), Math.cos(time * 28 + 2)], 1);
      f.mouth(true);
    }
    const r = this.rings.get(p.id)!;
    const roof = this.way.roofs[p.roof];
    r.visible = p.gone <= 0 && (p.ground || (p.y > roof.y && Math.abs(p.z - roof.z) < roof.l && Math.abs(p.x - roof.x) < roof.w));
    r.position.set(p.x, p.ground ? p.y + 0.04 : roof.y + 0.04, p.z);
    if (roof.k === 'giebel' && p.ground) r.rotation.set(-Math.PI / 2, p.x > roof.x ? 0.46 : -0.46, 0);
    else r.rotation.set(-Math.PI / 2, 0, 0);
    if (p.hotfoot > 0 && p.ground && Math.random() < dt * 50) this.stage.fx.burst({ x: p.x, y: p.y + 0.2, z: p.z }, ['#ff7a1f', '#ffd35a', '#e5402f'], { n: 1, speed: 1, up: 1.4, g: -1, size: 0.16, life: 0.5, floor: -99 });
    if (p.dash > 0 && Math.random() < dt * 30) this.stage.fx.puff({ x: p.x, y: p.y + 0.1, z: p.z }, 1);
  }

  private follow(t: Seat, p: Runner, dt: number): void {
    if (Number.isNaN(t.y)) {
      t.y = p.y;
      t.x = p.x;
      t.cam.position.z = p.z + 6.6;
    }
    // Die Kamera bleibt auf Dachhöhe, wenn man fällt, und wackelt bei Sprüngen nicht mit.
    const roof = this.way.roofs[p.roof];
    const y = p.gone > 0 ? roof.y : Math.max(p.y, roof.y - 0.8);
    t.y = damp(t.y, y, p.ground || p.gone > 0 ? 7 : 2.6, dt);
    t.x = damp(t.x, p.x, 5, dt);
    const z = p.gone > 0 ? roof.z + roof.l : p.z;
    t.cam.position.set(t.x * 0.98, t.y + 4.1, damp(t.cam.position.z, z + 6.6, 9, dt));
    t.cam.lookAt(t.x, t.y + 0.7, t.cam.position.z - 12);
    t.cam.fov = damp(t.cam.fov, p.hotfoot > 0 ? 72 : 60, 5, dt);
    t.shadow.set(p.x, t.y, t.cam.position.z - 17);
    setText(t.place, `${p.place}.`);
    setText(t.way, p.fin ? 'Im Ziel!' : `${Math.round(Math.min(1, Math.max(0, p.z / this.way.finish)) * 100)} %`);
    t.speed.style.opacity = p.hotfoot > 0 ? '0.7' : '0';
    t.call -= dt;
    t.note.classList.toggle('an', t.call > 0);
  }

  private event(e: FairFx): void {
    const at = { x: e.x ?? 0, y: e.y ?? 0, z: e.z ?? 0 };
    const { fx } = this.stage;
    const seat = this.seats.find((t) => t.id === e.id);
    const note = (text: string) => {
      if (!seat) return;
      setText(seat.note, text);
      seat.call = 1.1;
    };
    switch (e.k) {
      case 'hopp':
        fx.puff({ ...at, y: at.y + 0.1 }, 3);
        break;
      case 'rumms':
        fx.puff({ ...at, y: at.y + 0.1 }, 6, 0.24);
        break;
      case 'boing': {
        const roof = this.way.roofs.filter((r) => r.k === 'markise').sort((a, b) => Math.abs(a.z - at.z) - Math.abs(b.z - at.z))[0];
        const a = roof && this.awnings.get(roof.n);
        if (a) a.k = 1;
        fx.word('BOING!', { ...at, y: at.y + 2.4 }, '#ffb928', 0.055, 0.7);
        break;
      }
      case 'bumm':
        fx.word('WUMMS!', { ...at, y: at.y + 1.6 }, '#ffb928', 0.05, 0.6);
        fx.burst(at, ['#fff6e4', '#ffb928'], { n: 10, speed: 3.4, size: 0.1, floor: at.y - 0.9 });
        break;
      case 'loeffel':
      case 'wursthieb':
        fx.word(e.k === 'loeffel' ? 'KIKERIKI!' : 'WURST!', { ...at, y: at.y + 1.5 }, '#ff7a4a', 0.06, 0.9);
        fx.burst(at, ['#ffffff', '#ffb928'], { n: 14, speed: 4, size: 0.11, floor: at.y - 1 });
        if (seat) this.stage.rumble(0.3);
        break;
      case 'chili':
        note('Schaaaarf!');
        fx.burst({ ...at, y: at.y + 1 }, ['#ff7a1f', '#ffd35a', '#e5402f'], { n: 20, speed: 4, size: 0.13, floor: at.y });
        break;
      case 'kraxel':
        note('Festgehalten!');
        break;
      case 'heu':
        note('Ab ins Heu!');
        fx.burst(at, ['#e9c25a', '#f6dc8a'], { n: 26, speed: 4, up: 6, size: 0.15, floor: -99 });
        break;
      case 'plopp':
        fx.puff(at, 6);
        break;
      case 'ziel':
        note('Im Ziel!');
        fx.burst({ ...at, y: at.y + 3 }, ['#e5402f', '#ffb928', '#2b78d8', '#3f9b3c', '#f2649b'], { n: 50, speed: 5, up: 4, g: 4, life: 2, floor: at.y });
        break;
    }
  }

  tiles(): Tile[] {
    const out: Tile[] = this.seats.map((t) => ({ cam: t.cam, id: t.id, shadowAt: t.shadow }));
    if (out.length === 3) out.push({ cam: this.over, shadowAt: this.overAt });
    return out;
  }
}
