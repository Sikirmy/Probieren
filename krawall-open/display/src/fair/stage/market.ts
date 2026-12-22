// Das Marktviertel der Tomatenschlacht: enge Gassen, verputzte Häuser, Markisen, Blumen – gebaut um die Quader, mit
// denen das Spiel rechnet (games/arena.ts).

import * as THREE from 'three';
import { mulberry32 } from '@krawall/shared';
import { BLOCKS, HALF, SITES } from '../games/arena';
import type { Block } from '../games/arena';
import { bake, box, horizon, house, island, painted } from './build';
import { bunting } from './crowd';
import { flowers, meadow } from './nature';
import { worldMat } from './racetrack';
import type { Spot, Stage } from './Stage';

const PLASTER = ['#f4c79a', '#f1b3a0', '#f7dca6', '#cfe0cf', '#bcd8e2', '#f3cfc6'];
const ROOF = '#cf6240';
const WOOD = '#8a5a3c';

/** Pflaster mit hellen Bahnen, Rinne in der Mitte und aufgemalten Kochstellen. */
const pave = () => worldMat(`
  vec2 p=vW.xz; float korn=noise3(vec3(p.x*7.,1.,p.y*7.));
  vec2 q=p*1.55; q.x+=step(.5,fract(q.y*.5))*.5; vec2 f=fract(q)-.5; vec2 id=floor(q);
  float stein=smoothstep(.5,.37,max(abs(f.x),abs(f.y))+.1*dot(f,f));
  vec3 st=mix(vec3(.55,.40,.28),vec3(.82,.66,.47),hash3(vec3(id,2.)));
  st=mix(st,vec3(.62,.36,.26),step(.86,hash3(vec3(id,7.)))*.6);
  vec3 c=mix(vec3(.33,.22,.16),st*(.84+.3*korn),stein);
  c*=.82+.3*noise3(vec3(p.x*.22,4.,p.y*.22));
  ${SITES.map((s) => `{ vec2 o=p-vec2(${s.x.toFixed(2)},${s.z.toFixed(2)}); float r=length(o); float aa=fwidth(r)+.02;
    float ringe=(1.-smoothstep(.12,.12+aa,abs(r-${s.r.toFixed(2)})))*step(.22,fract(atan(o.y,o.x)*2.546));
    c=mix(c,vec3(.95,.72,.13),ringe*.9); c=mix(c,c*vec3(1.16,1.02,.72),(1.-smoothstep(${(s.r - 0.1).toFixed(2)},${s.r.toFixed(2)},r))*.75); }`).join('\n')}
  diffuseColor.rgb=c;`, 'pflaster', 0.86);

export const awning = (w: number, a: string, b: string): THREE.Group => {
  const g = new THREE.Group();
  const n = Math.round(w / 0.34);
  for (let i = 0; i < n; i++) {
    const s = box(w / n, 0.05, 1.1, i % 2 ? a : b, -w / 2 + (w / n) * (i + 0.5), 0, 0.5);
    s.rotation.x = 0.42;
    g.add(s, box(w / n, 0.2, 0.04, i % 2 ? a : b, -w / 2 + (w / n) * (i + 0.5), -0.32, 1.0));
  }
  return g;
};

/** Verputztes Haus rundum mit Fenstern, Sockel, Balken und Ziegeldach. */
function block(b: Block, i: number): THREE.Group {
  const g = new THREE.Group();
  const [w, d] = [b.w * 2, b.d * 2];
  const tone = PLASTER[(i * 2) % PLASTER.length];
  const body = b.h - 1.1;
  g.add(box(w, body, d, tone, 0, body / 2, 0), box(w + 0.1, 0.55, d + 0.1, '#b08a72', 0, 0.27, 0), box(w + 0.14, 0.2, d + 0.14, WOOD, 0, 2.75, 0), box(w + 0.2, 0.24, d + 0.2, '#fff0d2', 0, body - 0.1, 0));
  // Walmdach aus vier Flächen
  const o = 0.55;
  const [hx, hz] = [w / 2 + o, d / 2 + o];
  const run = Math.max(0, hx - hz);
  const deep = Math.max(0, hz - hx);
  const top = Math.min(hx, hz) * 0.62;
  const v = [[-hx, 0, -hz], [hx, 0, -hz], [hx, 0, hz], [-hx, 0, hz], [-run, top, -deep], [run, top, deep]];
  const faces = run > 0 ? [[3, 2, 5], [3, 5, 4], [1, 0, 4], [1, 4, 5], [2, 1, 5], [0, 3, 4]] : [[2, 1, 4], [2, 4, 5], [0, 3, 5], [0, 5, 4], [3, 2, 5], [1, 0, 4]];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(faces.flat().flatMap((k) => v[k]), 3));
  geo.computeVertexNormals();
  const roof = painted(geo, ROOF);
  roof.position.y = body;
  g.add(roof, box(hx * 2, 0.12, hz * 2, '#a84c30', 0, body - 0.02, 0));
  // Ziegelreihen
  for (const s of [-1, 1]) for (let k = 1; k < 5; k++) {
    const t = k / 5;
    g.add(box((hx - t * Math.min(hx, hz)) * 2, 0.07, 0.1, '#dd7750', 0, body + top * t + 0.03, s * (hz - t * Math.min(hx, hz))));
    g.add(box(0.1, 0.07, (hz - t * Math.min(hx, hz)) * 2, '#dd7750', s * (hx - t * Math.min(hx, hz)), body + top * t + 0.03, 0));
  }
  const side = (len: number, x: number, z: number, r: number, seed: number) => {
    const f = new THREE.Group();
    const n = Math.max(1, Math.floor(len / 2.1));
    for (let k = 0; k < n; k++) {
      const px = -len / 2 + (len / n) * (k + 0.5);
      const shutter = ['#3f8f93', '#8a4a5c', '#3f7a4a', '#c9573a'][(seed + i) % 4];
      f.add(box(0.95, 1.2, 0.06, '#fff6e4', px, 3.75, 0.02), box(0.72, 0.98, 0.08, '#4f8198', px, 3.75, 0.03), box(0.05, 0.98, 0.1, '#fff6e4', px, 3.75, 0.04), box(0.72, 0.05, 0.1, '#fff6e4', px, 3.8, 0.04));
      for (const q of [-1, 1]) f.add(box(0.36, 1.2, 0.08, shutter, px + q * 0.67, 3.75, 0.05));
      f.add(box(1.1, 0.2, 0.3, '#b46a4c', px, 3.03, 0.16));
      for (let u = 0; u < 5; u++) f.add(painted(new THREE.SphereGeometry(0.12, 7, 5), ['#f2649b', '#ffd35a', '#e5402f', '#ffffff'][(u + k + seed) % 4]).translateX(px - 0.42 + u * 0.21).translateY(3.2).translateZ(0.17));
      if ((k + seed) % 2 === 0) {
        f.add(box(1.12, 2.12, 0.08, '#fff0d2', px, 1.06, 0.03), box(0.9, 1.98, 0.1, ['#8a4a33', '#2f7f78', '#94603f'][(k + i) % 3], px, 0.99, 0.05), box(0.07, 0.07, 0.08, '#ffb928', px + 0.3, 1.0, 0.13));
        const a = awning(1.7, '#fff3d8', ['#e5402f', '#2b78d8', '#3f9b3c', '#ffb928'][(k + i + seed) % 4]);
        a.position.set(px, 2.62, 0.02);
        f.add(a);
      } else f.add(box(1.0, 1.0, 0.06, '#fff6e4', px, 1.6, 0.02), box(0.8, 0.8, 0.08, '#4f8198', px, 1.6, 0.03), box(0.05, 0.8, 0.1, '#fff6e4', px, 1.6, 0.04), box(1.15, 0.1, 0.24, WOOD, px, 1.05, 0.1));
    }
    f.position.set(x, 0, z);
    f.rotation.y = r;
    g.add(f);
  };
  side(w, 0, d / 2, 0, 0);
  side(w, 0, -d / 2, Math.PI, 1);
  side(d, w / 2, 0, Math.PI / 2, 1);
  side(d, -w / 2, 0, -Math.PI / 2, 0);
  g.add(box(0.7, 1.5, 0.7, '#b46a4c', w * 0.2, body + top * 0.7 + 0.3, 0), box(0.85, 0.18, 0.85, WOOD, w * 0.2, body + top * 0.7 + 1.05, 0));
  g.position.set(b.x, 0, b.z);
  return g;
}

export function market(stage: Stage): THREE.Group {
  const out = new THREE.Group();
  const rnd = mulberry32(5);
  out.add(island(41, 34, '#8fc25a', '#b9825a', 14, 12), horizon(stage, 95, -6));
  const ground = new THREE.PlaneGeometry(HALF.x * 2 + 1, HALF.z * 2 + 1).rotateX(-Math.PI / 2);
  ground.setAttribute('bahn', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
  const floor = new THREE.Mesh(ground, pave());
  floor.position.y = 0.012;
  floor.receiveShadow = true;
  floor.userData.own = true;
  out.add(floor);

  const g = new THREE.Group();
  const crates: Spot[] = [];
  const barrels: Spot[] = [];
  BLOCKS.forEach((b, i) => {
    const y = b.y ?? 0;
    switch (b.k) {
      case 'haus':
        g.add(block(b, i));
        break;
      case 'mauer': {
        const long = b.w > b.d;
        const [w, d] = [b.w * 2, b.d * 2];
        g.add(box(w, b.h - 0.2, d, ['#efc79c', '#eab89a'][i % 2], b.x, (b.h - 0.2) / 2, b.z), box(w + 0.08, 0.4, d + 0.08, '#b08a72', b.x, 0.2, b.z));
        const n = Math.round((long ? w : d) / 0.45);
        for (let k = 0; k < n; k++) {
          const t = -0.5 + (k + 0.5) / n;
          const tile = painted(new THREE.CylinderGeometry(0.2, 0.2, (long ? d : w) + 0.24, 8, 1), k % 2 ? ROOF : '#dd7750');
          if (long) tile.rotation.x = Math.PI / 2;
          else tile.rotation.z = Math.PI / 2;
          tile.position.set(b.x + (long ? t * w : 0), b.h - 0.17, b.z + (long ? 0 : t * d));
          g.add(tile);
        }
        break;
      }
      case 'turm': {
        const w = b.w * 2;
        g.add(box(w, 7.4, w, '#f1b3a0', b.x, 3.7, b.z), box(w + 0.16, 0.7, w + 0.16, '#b08a72', b.x, 0.35, b.z), box(w + 0.3, 0.3, w + 0.3, '#fff0d2', b.x, 5.0, b.z), box(w + 0.3, 0.3, w + 0.3, '#fff0d2', b.x, 7.4, b.z));
        const hat = painted(new THREE.ConeGeometry(w * 0.86, 2.6, 4).rotateY(Math.PI / 4), ROOF);
        hat.position.set(b.x, 8.8, b.z);
        g.add(hat);
        for (let q = 0; q < 4; q++) {
          const a = (q * Math.PI) / 2;
          const [sx, sz] = [Math.sin(a), Math.cos(a)];
          const face = painted(new THREE.CylinderGeometry(0.72, 0.72, 0.12, 24).rotateX(Math.PI / 2), '#fffaf0');
          const rim = painted(new THREE.TorusGeometry(0.74, 0.08, 8, 24), '#ffb928');
          const hand = box(0.07, 0.5, 0.05, '#33232e', 0, 0.2, 0.09);
          const small = box(0.34, 0.07, 0.05, '#33232e', 0.14, 0, 0.09);
          const c = new THREE.Group();
          c.add(face, rim, hand, small);
          c.position.set(b.x + sx * (b.w + 0.03), 6.2, b.z + sz * (b.w + 0.03));
          c.rotation.y = a;
          g.add(c);
          const door = box(0.9, 1.9, 0.1, '#8a4a33', b.x + sx * (b.w + 0.02), 0.95, b.z + sz * (b.w + 0.02));
          door.rotation.y = a;
          if (q % 2) g.add(door);
        }
        break;
      }
      case 'podest': {
        const [w, d] = [b.w * 2, b.d * 2];
        for (let k = 0; k < 9; k++) g.add(box(w / 9 - 0.03, 0.12, d, k % 2 ? '#c98a55' : '#d9a06a', b.x - b.w + (w / 9) * (k + 0.5), b.h - 0.06, b.z));
        g.add(box(w - 0.1, b.h - 0.12, d - 0.1, '#94603f', b.x, (b.h - 0.12) / 2, b.z));
        break;
      }
      case 'karren': {
        const [w, d] = [b.w * 2, b.d * 2];
        g.add(box(w, 0.75, d, '#3f8f93', b.x, 0.88, b.z), box(w + 0.1, 0.1, d + 0.1, '#fff0d2', b.x, 1.28, b.z));
        for (const q of [-1, 1]) for (const u of [-0.9, 0.9]) {
          const wheel = painted(new THREE.TorusGeometry(0.42, 0.08, 8, 20), '#ffb928');
          wheel.position.set(b.x + u, 0.5, b.z + q * (b.d + 0.06));
          g.add(wheel);
          for (let k = 0; k < 4; k++) {
            const spoke = box(0.06, 0.8, 0.05, '#c98a2f', b.x + u, 0.5, b.z + q * (b.d + 0.06));
            spoke.rotation.z = (k * Math.PI) / 4;
            g.add(spoke);
          }
        }
        for (let k = 0; k < 26; k++) {
          const t = painted(new THREE.SphereGeometry(0.17, 10, 7), k % 5 ? '#e5402f' : '#ffb928');
          t.position.set(b.x + (rnd() - 0.5) * (w - 0.5), 1.33 + rnd() * 0.12, b.z + (rnd() - 0.5) * (d - 0.4));
          g.add(t);
        }
        break;
      }
      case 'kiste':
        // Flache Kisten sind Stufen.
        crates.push({ x: b.x, y, z: b.z, s: (b.w * 2) / 1.0, sy: b.h / 0.92 });
        break;
      case 'fass':
        barrels.push({ x: b.x, z: b.z, s: 1.12 });
        break;
      case 'brunnen': {
        const p = stage.prop('brunnen');
        p.position.set(b.x, 0, b.z);
        p.scale.setScalar(0.92);
        out.add(p);
        break;
      }
      case 'stand': {
        const p = stage.prop('marktstand', ['#e5402f', '#2b78d8', '#3f9b3c', '#f7a90f'][i % 4]);
        p.position.set(b.x, 0, b.z);
        p.rotation.y = (b.r ?? 0) * (Math.PI / 2) + (b.z < 0 && !b.r ? Math.PI : 0);
        p.scale.setScalar(1.08);
        out.add(p);
        break;
      }
    }
  });
  out.add(stage.many('holzkiste', crates), stage.many('fass', barrels));

  // Aussenmauer, dahinter Häuserzeilen
  const [X, Z] = [HALF.x, HALF.z];
  for (const s of [-1, 1]) {
    g.add(box(X * 2 + 1.4, 3, 0.7, '#f0c9a0', 0, 1.5, s * (Z + 0.35)), box(0.7, 3, Z * 2, '#f0c9a0', s * (X + 0.35), 1.5, 0));
    g.add(box(X * 2 + 1.6, 0.22, 0.95, ROOF, 0, 3.08, s * (Z + 0.35)), box(0.95, 0.22, Z * 2, ROOF, s * (X + 0.35), 3.08, 0));
    g.add(box(X * 2, 0.5, 0.1, '#b08a72', 0, 0.25, s * (Z - 0.02)), box(0.1, 0.5, Z * 2, '#b08a72', s * (X - 0.02), 0.25, 0));
  }
  let n = 0;
  const row = (x: number, z: number, r: number) => {
    const h = house(4.8 + (n % 3) * 0.4, 5 + (n % 4) * 0.8, 4, PLASTER[n % 6], n % 3 ? ROOF : '#b8473a');
    n++;
    h.position.set(x, 0, z);
    h.rotation.y = r;
    g.add(h);
  };
  for (let x = -X + 2; x < X; x += 5.4) {
    row(x, -Z - 2.8, 0);
    row(x, Z + 2.8, Math.PI);
  }
  for (let z = -Z + 2.5; z < Z; z += 5.4) {
    row(-X - 2.8, z, Math.PI / 2);
    row(X + 2.8, z, -Math.PI / 2);
  }
  // Wimpel über den Gassen
  for (const [x0, z0, x1, z1] of [[-9, -8.4, -11, -16.4], [1, -8.4, 3.6, -16.4], [-9, 8.4, -11, 16.4], [1, 8.4, 3.4, 16.4], [1, -3.6, 5.3, -1], [1, 3.6, 5.3, 1], [-9, -3.6, -9, 3.6], [13.1, -3, 7.5, -0.6], [13.1, 3, 7.5, 0.6], [16.8, -3.6, 16.8, -9.6], [16.8, 3.6, 16.8, 9.6]]) {
    g.add(bunting(new THREE.Vector3(x0, 4.4, z0), new THREE.Vector3(x1, x1 > 16 || Math.abs(z1) > 16 ? 3.1 : 4.6, z1), 0.7));
  }
  // Schilder zu den Kochstellen und Blumentöpfe an den Wänden
  const pots: Spot[] = [];
  for (const [x, z] of [[-9.3, -8.7], [1.3, -8.7], [-9.3, 8.7], [1.3, 8.7], [-9.3, -3.3], [1.3, 3.3], [13, -3.9], [13, 3.9], [22.5, -8], [22.5, 8], [-22.5, 7], [-22.5, -7], [21, -16], [21, 16], [-20, 16], [-20, -16]]) pots.push({ x, z, r: x, s: 0.62 });
  out.add(stage.many('pflanze', pots));
  for (let i = 0; i < 26; i++) {
    const s = i % 2 ? 1 : -1;
    const x = -21 + (i / 26) * 42;
    const h = 0.5 + rnd() * 0.5;
    const pot = painted(new THREE.CylinderGeometry(0.17, 0.13, 0.3, 10), '#c9674a');
    pot.position.set(x, 0.15, s * (Z - 0.25));
    const bush = painted(new THREE.IcosahedronGeometry(0.24, 1).scale(1, h * 1.5, 0.9), i % 3 ? '#4f9b3f' : '#7ab648', { finish: 'laub' });
    bush.position.set(x, 0.3 + h * 0.3, s * (Z - 0.25));
    g.add(pot, bush);
  }
  out.add(bake(g));
  out.add(flowers([...Array(60)].map(() => ({ x: -21 + rnd() * 42, y: 0.42 + rnd() * 0.35, z: (rnd() < 0.5 ? -1 : 1) * (Z - 0.25 + rnd() * 0.1) }))));
  out.add(meadow(900, -38, -31, 38, 31, (x, z) => (Math.abs(x) > X + 6 || Math.abs(z) > Z + 6) && (x / 39) ** 2 + (z / 32) ** 2 < 0.93));
  const trees: Spot[] = [];
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * 6.283;
    trees.push({ x: Math.cos(a) * 34.5, z: Math.sin(a) * 27.5, r: i, s: 1.9 + rnd() * 0.8 });
  }
  out.add(stage.many('baum', trees.filter((_, i) => i % 3 === 0), undefined, true), stage.many('tanne', trees.filter((_, i) => i % 3 === 1), undefined, true), stage.many('baum_rosa', trees.filter((_, i) => i % 3 === 2), undefined, true));
  return out;
}

// ── Waffen: Lauf zeigt nach +z, Griff im Ursprung ──

const tube = (r: number, len: number, color: string, z: number, y = 0, o = {}, r2 = r) => {
  const m = painted(new THREE.CylinderGeometry(r2, r, len, 16).rotateX(Math.PI / 2), color, o);
  m.position.set(0, y, z + len / 2);
  return m;
};

export interface Gun {
  root: THREE.Group;
  /** Sichtbare Tomaten im Trichter. */
  load: THREE.Object3D[];
}

export function gun(stage: Stage, kind: number, color: string): Gun {
  const root = new THREE.Group();
  const load: THREE.Object3D[] = [];
  const g = new THREE.Group();
  if (kind === 0) {
    const p = stage.prop('pfanne', color);
    p.position.set(0, 0.02, 0);
    p.rotation.x = 0.35;
    p.scale.setScalar(1.05);
    root.add(p);
    return { root, load };
  }
  if (kind === 1) {
    g.add(box(0.15, 0.17, 0.5, color, 0, 0.09, 0.16), box(0.17, 0.05, 0.52, '#fff0d2', 0, 0.09, 0.16), box(0.09, 0.22, 0.11, WOOD, 0, -0.09, 0), box(0.1, 0.14, 0.34, WOOD, 0, 0.05, -0.24), box(0.12, 0.2, 0.06, '#33232e', 0, 0.04, -0.42));
    g.add(tube(0.055, 0.36, '#aab7bd', 0.4, 0.1, { finish: 'metall' }), tube(0.09, 0.1, '#ffb928', 0.72, 0.1, { finish: 'metall' }, 0.075), tube(0.06, 0.02, '#33232e', 0.81, 0.1), box(0.07, 0.13, 0.08, WOOD, 0, -0.06, 0.34));
    // Trichter mit Tomaten
    const bowl = painted(new THREE.LatheGeometry([[0, 0], [0.08, 0], [0.175, 0.15], [0.16, 0.15], [0.07, 0.02], [0, 0.02]].map(([x, y]) => new THREE.Vector2(x, y)), 20), '#ffd98a');
    bowl.position.set(0, 0.175, 0.14);
    const rim = painted(new THREE.TorusGeometry(0.17, 0.018, 8, 22).rotateX(Math.PI / 2), '#ffb928');
    rim.position.set(0, 0.325, 0.14);
    g.add(bowl, rim);
    [[0, 0.25, 0], [0.09, 0.3, 0.03], [-0.08, 0.3, 0.05], [0.01, 0.31, -0.09], [0.02, 0.38, 0.02]].forEach(([x, y, z]) => {
      const t = stage.prop('tomate');
      t.position.set(x, y, 0.14 + z);
      t.scale.setScalar(0.68);
      load.push(t);
      root.add(t);
    });
  } else {
    // Gurke als Lauf, Zielfernrohr aus Messing, Holzschaft
    const shape: THREE.Vector2[] = [];
    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      shape.push(new THREE.Vector2(0.082 * Math.sin(Math.PI * Math.min(1, 0.06 + t * 0.94)) ** 0.28 + 0.004 * Math.sin(i * 2.6), t * 1.05));
    }
    const lathe = new THREE.LatheGeometry(shape, 18);
    const cu = painted(lathe, '#4c9a3a');
    const pos = lathe.getAttribute('position');
    const col = lathe.getAttribute('color');
    const [A, B] = [new THREE.Color('#3b8431'), new THREE.Color('#93c95c')];
    for (let i = 0; i < pos.count; i++) {
      const c = Math.sin(Math.atan2(pos.getZ(i), pos.getX(i)) * 7) > 0.45 ? B : A;
      col.setXYZ(i, c.r, c.g, c.b);
    }
    cu.rotation.x = Math.PI / 2;
    cu.position.set(0, 0.1, 0.12);
    g.add(cu, tube(0.05, 0.03, '#d8edae', 1.14, 0.1), box(0.1, 0.12, 0.5, WOOD, 0, 0.02, 0.1), box(0.1, 0.17, 0.4, WOOD, 0, -0.01, -0.28), box(0.12, 0.21, 0.05, color, 0, -0.02, -0.5), box(0.08, 0.2, 0.1, WOOD, 0, -0.11, 0));
    g.add(tube(0.052, 0.34, '#33232e', 0.06, 0.28), tube(0.06, 0.05, '#ffb928', 0.4, 0.28, { finish: 'metall' }), tube(0.058, 0.05, '#ffb928', 0.02, 0.28, { finish: 'metall' }), box(0.03, 0.1, 0.05, '#aab7bd', 0, 0.2, 0.14), box(0.03, 0.1, 0.05, '#aab7bd', 0, 0.2, 0.32), box(0.12, 0.05, 0.12, color, 0, 0.1, 0.5));
    for (const z of [0.28, 0.72]) g.add(painted(new THREE.TorusGeometry(0.088, 0.016, 8, 20), '#f2b233', { finish: 'metall' }).translateZ(z).translateY(0.1));
  }
  root.add(bake(g));
  return { root, load };
}

/** Schnellkochtopf: dampft, klappert und geht hoch. */
export function cooker(): { root: THREE.Group; lid: THREE.Object3D; lamp: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial> } {
  const root = new THREE.Group();
  const g = new THREE.Group();
  const turn = (pts: number[][], color: string, mat = 'metall') => painted(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 26), color, { finish: mat });
  g.add(turn([[0, 0], [0.4, 0], [0.47, 0.06], [0.48, 0.5], [0.52, 0.54], [0.5, 0.58]], '#d5402f'));
  for (const s of [-1, 1]) g.add(box(0.2, 0.09, 0.22, '#33232e', s * 0.58, 0.42, 0));
  g.add(painted(new THREE.TorusGeometry(0.485, 0.025, 8, 28).rotateX(Math.PI / 2), '#ffb928', { finish: 'metall' }).translateY(0.25));
  // Drohender Blick
  for (const s of [-1, 1]) {
    const eye = painted(new THREE.SphereGeometry(0.085, 12, 9), '#fffaf0');
    eye.position.set(s * 0.13, 0.32, 0.44);
    const dot = painted(new THREE.SphereGeometry(0.04, 9, 7), '#33232e');
    dot.position.set(s * 0.12, 0.31, 0.52);
    const brow = box(0.17, 0.04, 0.05, '#33232e', s * 0.13, 0.43, 0.5);
    brow.rotation.z = s * 0.4;
    g.add(eye, dot, brow);
  }
  const lid = new THREE.Group();
  const l = new THREE.Group();
  l.add(turn([[0.5, 0], [0.47, 0.07], [0.3, 0.15], [0, 0.18]], '#aab7bd'), box(0.34, 0.07, 0.1, '#33232e', 0, 0.24, 0), turn([[0, 0.3], [0.05, 0.3], [0.06, 0.4], [0.03, 0.44], [0, 0.45]], '#ffb928').translateX(0.24).translateY(-0.18));
  lid.add(bake(l));
  lid.position.y = 0.58;
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 9), new THREE.MeshBasicMaterial({ color: '#ff3b1f' }));
  lamp.position.set(-0.24, 0.2, 0);
  lamp.userData.own = true;
  lid.add(lamp);
  root.add(bake(g), lid);
  return { root, lid, lamp };
}
