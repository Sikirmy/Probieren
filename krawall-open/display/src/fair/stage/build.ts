// Kleine Bauhelfer für die Welten der Minispiele: gemalte Formen, schwebende Inseln, Häuser, Wolken.

import * as THREE from 'three';
import { mulberry32 } from '@krawall/shared';
import { finish } from './Stage';
import type { Stage } from './Stage';

const C = new THREE.Color();
const D = new THREE.Color();

/** Färbt eine Form einfarbig (mit etwas Unruhe) und gibt sie als Netz mit gemeinsamem Material zurück. */
export function painted(geo: THREE.BufferGeometry, color: string, o: { finish?: string; vary?: number; shadow?: boolean } = {}): THREE.Mesh {
  tint(geo, () => color, o.vary ?? 0);
  const mesh = new THREE.Mesh(geo, finish(o.finish ?? 'bemalt'));
  mesh.castShadow = o.shadow ?? true;
  mesh.receiveShadow = true;
  mesh.userData.own = true;
  return mesh;
}

export function tint(geo: THREE.BufferGeometry, color: (x: number, y: number, z: number) => string, vary = 0): void {
  const pos = geo.getAttribute('position');
  const out = new Float32Array(pos.count * 3);
  const rnd = mulberry32(pos.count);
  for (let i = 0; i < pos.count; i++) {
    C.set(color(pos.getX(i), pos.getY(i), pos.getZ(i)));
    if (vary) C.lerp(D.set(rnd() < 0.5 ? '#ffffff' : '#7a4b2a'), rnd() * vary);
    out.set([C.r, C.g, C.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(out, 3));
}

export const box = (w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0): THREE.Mesh => {
  const m = painted(new THREE.BoxGeometry(w, h, d), color);
  m.position.set(x, y, z);
  return m;
};

/** Schwebende Insel: Wiese (oder Sand) oben, Fels nach unten spitz zulaufend. Oberkante bei y = 0. */
export function island(rx: number, rz: number, top = '#8fc25a', rock = '#b9825a', deep = 7, seed = 3): THREE.Group {
  const g = new THREE.Group();
  const rnd = mulberry32(seed);
  const waves = [...Array(5)].map((_, i) => [i + 2, rnd() * 6, 0.05 / (1 + i * 0.4)] as const);
  const edge = (a: number) => 1 + waves.reduce((s, [n, p, k]) => s + Math.sin(a * n + p) * k, 0);
  const rings: [number, number, string][] = [
    [0, 0, top], [0.5, 0, top], [0.9, 0, top], [0.97, -0.05, top], [1, -0.25, top], [0.985, -0.6, top], [0.94, -0.75, rock], [0.9, -0.2 * deep, rock], [0.72, -0.42 * deep, '#a06c4a'], [0.42, -0.75 * deep, '#8d5d44'], [0.02, -deep, '#7d513f'],
  ];
  const n = 72;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  rings.forEach(([r, y, c], i) => {
    for (let j = 0; j <= n; j++) {
      const a = (j / n) * Math.PI * 2;
      const k = r * edge(a) * (i > 6 ? 1 + 0.1 * Math.sin(a * 9 + i * 2) : 1);
      pos.push(Math.cos(a) * rx * k, y - (i > 6 && i < 10 ? 0.35 * Math.sin(a * 7 + i) : 0), Math.sin(a) * rz * k);
      C.set(c).lerp(D.set(i > 5 ? '#6e4636' : '#ffe48a'), 0.12 * (0.5 + 0.5 * Math.sin(a * 5 + i)));
      col.push(C.r, C.g, C.b);
      if (i > 0 && j > 0) {
        const p = i * (n + 1) + j;
        const q = p - n - 1;
        idx.push(q - 1, p, p - 1, q - 1, q, p);
      }
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, finish('bemalt'));
  mesh.receiveShadow = true;
  mesh.userData.own = true;
  g.add(mesh);
  return g;
}

const cloudMat = new THREE.MeshStandardMaterial({ color: '#fffaf0', roughness: 1, fog: false, emissive: '#ffe9cc', emissiveIntensity: 0.32 });
const cloudGeo = new THREE.SphereGeometry(1, 16, 11);
const PUFFS = [[0, 0, 0, 1], [1.1, -0.15, 0.1, 0.75], [-1.15, -0.2, 0, 0.7], [0.45, 0.5, -0.1, 0.72], [1.9, -0.35, 0, 0.45], [-1.85, -0.4, 0.1, 0.4]];

export function clouds(list: [number, number, number, number][]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(cloudGeo, cloudMat, list.length * PUFFS.length);
  const m = new THREE.Matrix4();
  list.forEach(([x, y, z, s], i) => PUFFS.forEach(([a, b, c, r], j) => {
    m.makeScale(r * s, r * s * 0.82, r * s * 0.8).setPosition(x + a * s, y + b * s, z + c * s);
    mesh.setMatrixAt(i * PUFFS.length + j, m);
  }));
  return mesh;
}

/** Ferne Inseln und Wolken rundherum. */
export function horizon(stage: Stage, r = 46, y = 0): THREE.Group {
  const g = new THREE.Group();
  const list: [number, number, number, number][] = [];
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + 0.3;
    list.push([Math.sin(a) * r * (1.1 + (i % 3) * 0.2), y + ((i * 7) % 5) * 3 - 5, Math.cos(a) * r * (1.1 + (i % 3) * 0.2), 3 + (i % 3)]);
  }
  g.add(clouds(list));
  [[0.5, 1], [2.3, 2], [3.4, 3], [4.6, 1], [5.6, 2]].forEach(([a, n], i) => {
    const p = stage.many(`insel_${n}_netz`, [{ x: Math.sin(a) * r, y: y - 2 + (i % 2) * 4, z: Math.cos(a) * r, r: a * 2, s: 2.4 }]);
    p.children.forEach((c) => (c.castShadow = false));
    g.add(p);
  });
  return g;
}

/** Fachwerkhaus mit Giebel zur Strasse (+z). */
export function house(w: number, h: number, d: number, wall: string, roof: string): THREE.Group {
  const g = new THREE.Group();
  g.add(box(w, h, d, wall, 0, h / 2, 0));
  const beam = '#7a4a33';
  for (const x of [-w / 2 + 0.09, 0, w / 2 - 0.09]) g.add(box(0.18, h, 0.1, beam, x, h / 2, d / 2 + 0.03));
  for (const y of [0.1, h * 0.52, h - 0.08]) g.add(box(w, 0.17, 0.1, beam, 0, y, d / 2 + 0.03));
  const gable = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, w * 0.55)]);
  const top = painted(new THREE.ExtrudeGeometry(gable, { depth: d, bevelEnabled: false }), wall);
  top.position.set(0, h, -d / 2);
  g.add(top);
  const len = Math.hypot(w / 2, w * 0.55) + 0.35;
  for (const s of [-1, 1]) {
    const r = box(len, 0.16, d + 0.6, roof);
    r.position.set((s * w) / 4, h + w * 0.275 + 0.06, 0);
    r.rotation.z = -s * Math.atan2(w * 0.55, w / 2);
    g.add(r);
  }
  const win = (x: number, y: number) => {
    g.add(box(0.72, 0.85, 0.08, '#fff6e4', x, y, d / 2 + 0.05));
    g.add(box(0.54, 0.67, 0.08, '#5c95ad', x, y, d / 2 + 0.07));
    g.add(box(0.86, 0.14, 0.24, '#c65b3b', x, y - 0.47, d / 2 + 0.12));
    g.add(box(0.76, 0.16, 0.18, '#ee7ba0', x, y - 0.35, d / 2 + 0.13));
  };
  for (const x of [-w / 4, w / 4]) win(x, h * 0.75);
  g.add(box(0.9, h * 0.42, 0.08, '#a8553a', -w / 4, h * 0.21, d / 2 + 0.06));
  win(w / 4, h * 0.27);
  return g;
}

/** Fasst feste Teile nach Material zu je einem Netz zusammen – ein Zeichenbefehl statt hundert. */
export function bake(root: THREE.Object3D): THREE.Group {
  const groups = new Map<string, { mat: THREE.Material; cast: boolean; list: THREE.Mesh[] }>();
  const out = new THREE.Group();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh) return;
    const mat = m.material as THREE.Material;
    const key = `${mat.uuid}${m.castShadow}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { mat, cast: m.castShadow, list: [] }));
    g.list.push(m);
  });
  const v = new THREE.Vector3();
  const n = new THREE.Matrix3();
  for (const { mat, cast, list } of groups.values()) {
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    for (const m of list) {
      const geo = m.geometry;
      const [p, q, c] = [geo.getAttribute('position'), geo.getAttribute('normal'), geo.getAttribute('color')];
      n.getNormalMatrix(m.matrixWorld);
      // Gespiegelte Teile brauchen die umgekehrte Reihenfolge der Ecken.
      const flip = m.matrixWorld.determinant() < 0;
      const count = geo.index ? geo.index.count : p.count;
      for (let i = 0; i < count; i++) {
        const k = flip ? i - (i % 3) + [0, 2, 1][i % 3] : i;
        const j = geo.index ? geo.index.getX(k) : k;
        v.fromBufferAttribute(p, j).applyMatrix4(m.matrixWorld);
        pos.push(v.x, v.y, v.z);
        v.fromBufferAttribute(q, j).applyMatrix3(n).normalize();
        nor.push(v.x, v.y, v.z);
        if (c) col.push(c.getX(j), c.getY(j), c.getZ(j));
        else col.push(1, 1, 1);
      }
      if (m.userData.own) geo.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    mesh.userData.own = true;
    out.add(mesh);
  }
  return out;
}

/** Flacher Ring auf dem Boden (Markierung). */
export function ring(inner: number, outer: number, color: string, opacity = 0.9): THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial> {
  const m = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false }));
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 5;
  m.userData.own = true;
  return m;
}

/** Balken über einer Figur (Leben, Spannung). Schaut immer zur Kamera. */
export class Gauge {
  readonly root = new THREE.Group();
  private readonly fill: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

  constructor(private readonly w = 1.2, h = 0.16, color = '#6fdc4b') {
    const plane = (pw: number, ph: number, c: string, order: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), new THREE.MeshBasicMaterial({ color: c, depthTest: false, transparent: true, fog: false, toneMapped: false }));
      m.renderOrder = order;
      m.userData.own = true;
      this.root.add(m);
      return m;
    };
    plane(w + 0.08, h + 0.08, '#33232e', 21);
    this.fill = plane(w, h, color, 22);
  }

  set(v: number, cam: THREE.Camera, color?: string): void {
    const k = Math.min(1, Math.max(0.001, v));
    this.fill.scale.x = k;
    this.fill.position.x = (-(1 - k) * this.w) / 2;
    if (color) this.fill.material.color.set(color);
    this.root.quaternion.copy(cam.quaternion);
  }
}
