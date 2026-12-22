// Publikum: viele kleine Leute in vier Zeichenbefehlen. Sie wippen von selbst und springen, wenn etwas passiert.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '@krawall/shared';
import { box, painted } from './build';
import type { Spot } from './Stage';
import { clock } from './surface';

/** 0 = ruhig, 1 = tobt. Klingt von selbst ab. */
export const cheer = { value: 0 };

function bouncy(color = '#ffffff'): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color });
  m.onBeforeCompile = (s) => {
    s.uniforms.zeit = clock;
    s.uniforms.jubel = cheer;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float zeit,jubel;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float ph=instanceMatrix[3].x*3.1+instanceMatrix[3].z*2.3;
      float hop=abs(sin(zeit*(3.+fract(ph)*1.5)+ph));
      transformed.y+=hop*(.03+jubel*.34);
      transformed.x+=sin(zeit*1.6+ph)*.05*position.y;`,
    );
  };
  return m;
}

const parts = (() => {
  const body = new THREE.CapsuleGeometry(0.19, 0.24, 2, 8).translate(0, 0.3, 0);
  const arms = [-1, 1].map((s) => new THREE.CylinderGeometry(0.05, 0.06, 0.28, 5, 1, true).rotateZ(s * 0.7).translate(s * 0.24, 0.42, 0.04));
  const head = new THREE.SphereGeometry(0.23, 10, 7).scale(1, 0.95, 0.95).translate(0, 0.76, 0);
  const nose = new THREE.SphereGeometry(0.035, 5, 3).translate(0, 0.74, 0.23);
  const hands = [-1, 1].map((s) => new THREE.SphereGeometry(0.06, 5, 4).translate(s * 0.34, 0.54, 0.04));
  const hair = new THREE.SphereGeometry(0.25, 9, 5, 0, 6.29, 0, 1.45).rotateX(-0.45).translate(0, 0.79, -0.02);
  const bun = new THREE.SphereGeometry(0.09, 6, 4).translate(0, 1.03, -0.06);
  const eyes = [-1, 1].map((s) => new THREE.SphereGeometry(0.036, 6, 4).translate(s * 0.085, 0.79, 0.205));
  const mouth = new THREE.SphereGeometry(0.05, 6, 3).scale(1.2, 0.7, 0.4).translate(0, 0.66, 0.205);
  return { body: mergeGeometries([body, ...arms]), head: mergeGeometries([head, nose, ...hands]), hair: mergeGeometries([hair, bun]), eyes: mergeGeometries([...eyes, mouth]) };
})();
const mats = { body: bouncy(), head: bouncy(), hair: bouncy(), eyes: bouncy('#2c1c22') };
const TOPS = ['#e5402f', '#2b78d8', '#ffb928', '#8d49c4', '#3f9b3c', '#f2649b', '#0fa3a3', '#fff0d2', '#f08a3c'];
const SKIN = ['#f7c9a4', '#eab48a', '#c98a5f', '#8f5a3c', '#ffd9bb', '#6d4430'];
const HAIR = ['#3a2620', '#7a4a2a', '#d9913c', '#f0d28a', '#c9502c', '#d8d8d8', '#241a1c'];

export function crowd(spots: Spot[], seed = 7): THREE.Group {
  const g = new THREE.Group();
  if (spots.length === 0) return g;
  if (spots.length > 75) {
    // Kleine Gruppen: Gezeichnet wird nur, wer im Bild ist.
    for (let i = 0; i < spots.length; i += 60) g.add(crowd(spots.slice(i, i + 60), seed + i));
    return g;
  }
  const rnd = mulberry32(seed);
  const c = new THREE.Color();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const looks = spots.map(() => [TOPS, SKIN, HAIR].map((l) => l[Math.floor(rnd() * l.length)]));
  (['body', 'head', 'hair', 'eyes'] as const).forEach((k, n) => {
    const inst = new THREE.InstancedMesh(parts[k], mats[k], spots.length);
    spots.forEach((p, i) => {
      const s = p.s ?? 1;
      m.compose(new THREE.Vector3(p.x, p.y ?? 0, p.z), q.setFromAxisAngle(up, p.r ?? 0), new THREE.Vector3(s, s, s));
      inst.setMatrixAt(i, m);
      if (n < 3) inst.setColorAt(i, c.set(looks[i][n]));
    });
    inst.castShadow = n < 2;
    inst.receiveShadow = true;
    inst.computeBoundingSphere();
    g.add(inst);
  });
  return g;
}

/** Holztribüne mit Publikum. Mitte der vordersten Reihe im Ursprung, Blick nach +z. Holz und Leute getrennt. */
export function tribune(w: number, rows: number, seed = 1, fill = 0.8): { wood: THREE.Group; spots: Spot[] } {
  const wood = new THREE.Group();
  const spots: Spot[] = [];
  const rnd = mulberry32(seed);
  for (let i = 0; i < rows; i++) {
    const y = 0.35 + i * 0.42;
    const z = -i * 0.75;
    wood.add(box(w, 0.1, 0.5, i % 2 ? '#c98a55' : '#d9a06a', 0, y, z), box(w, y, 0.08, '#8a5a3c', 0, y / 2, z - 0.22));
    for (let x = -w / 2 + 0.35; x < w / 2 - 0.2; x += 0.62) if (rnd() < fill) spots.push({ x: x + (rnd() - 0.5) * 0.12, y: y + 0.03, z, r: (rnd() - 0.5) * 0.4, s: 0.95 + rnd() * 0.25 });
  }
  const top = rows * 0.42 + 0.35;
  const back = -rows * 0.75 + 0.2;
  for (const s of [-1, 1]) wood.add(box(0.14, top + 1.5, 0.14, '#7a4a33', (s * w) / 2, (top + 1.5) / 2, back), box(0.14, 2.6, 0.14, '#7a4a33', (s * w) / 2, 1.3, 0.35));
  // Gestreiftes Dach
  const n = Math.max(4, Math.round(w / 0.7));
  const len = Math.hypot(rows * 0.75 + 0.6, top - 1.1);
  for (let i = 0; i < n; i++) {
    const s = painted(new THREE.BoxGeometry(w / n, 0.07, len), i % 2 ? '#fff3d8' : '#e5402f');
    s.position.set(-w / 2 + (w / n) * (i + 0.5), (top + 1.5 + 2.6) / 2, (back + 0.6) / 2);
    s.rotation.x = Math.atan2(top - 1.1, rows * 0.75 + 0.6);
    wood.add(s);
    const flap = painted(new THREE.CylinderGeometry(w / n / 2, w / n / 2, 0.06, 14, 1, false, 0, Math.PI), i % 2 ? '#fff3d8' : '#e5402f');
    flap.rotation.set(Math.PI / 2, Math.PI / 2, 0, 'YXZ');
    flap.position.set(s.position.x, 2.58, 0.62);
    wood.add(flap);
  }
  return { wood, spots };
}

/** Tribünen mitsamt Leuten in die Welt stellen. */
export function placeTribune(into: THREE.Group, t: { wood: THREE.Group; spots: Spot[] }, x: number, y: number, z: number, r: number): Spot[] {
  t.wood.position.set(x, y, z);
  t.wood.rotation.y = r;
  into.add(t.wood);
  const c = Math.cos(r);
  const s = Math.sin(r);
  return t.spots.map((p) => ({ ...p, x: x + p.x * c + p.z * s, y: y + (p.y ?? 0), z: z - p.x * s + p.z * c, r: (p.r ?? 0) + r }));
}

/** Wimpelkette zwischen zwei Punkten. */
export function bunting(a: THREE.Vector3, b: THREE.Vector3, sag = 0.5, colors = ['#e5402f', '#ffb928', '#2b78d8', '#3f9b3c', '#f2649b']): THREE.Group {
  const g = new THREE.Group();
  const n = Math.max(4, Math.round(a.distanceTo(b) / 0.5));
  const at = (u: number) => a.clone().lerp(b, u).setY(a.y + (b.y - a.y) * u - Math.sin(u * Math.PI) * sag);
  const turn = Math.atan2(b.x - a.x, b.z - a.z);
  for (let i = 0; i < n; i++) {
    const p = at((i + 0.5) / n);
    const flag = painted(new THREE.ConeGeometry(0.17, 0.36, 3), colors[i % colors.length], { shadow: false });
    flag.geometry.scale(1, 1, 0.22);
    flag.position.copy(p).y -= 0.18;
    flag.rotation.set(Math.PI, turn + Math.PI / 2, 0, 'YXZ');
    g.add(flag);
  }
  const line = painted(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([...Array(9)].map((_, i) => at(i / 8))), 24, 0.018, 5), '#fff0d2', { shadow: false });
  g.add(line);
  return g;
}
