// Kleinzeug auf dem Platz: Grasbüschel im Rough, Blumen und Büsche. Rein dekorativ, keine Kollision.
// Jede Sorte ist ein instanziertes Mesh (ein Zeichenaufruf), die Büschel wiegen sich im Wind.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash2 } from '@krawall/shared';
import type { Terrain } from '@krawall/shared';
import { swayMaterial } from './trees';
import type { BiomeTheme, HslRange } from './biome';

/** Mindestabstand zu Abschlag, Loch und Spielfläche, damit nichts Wichtiges verdeckt wird. */
export interface KeepClear {
  x: number;
  z: number;
  r: number;
}

let tuftGeo: THREE.BufferGeometry | null = null;
let flowerGeo: THREE.BufferGeometry | null = null;
let bushGeo: THREE.BufferGeometry | null = null;

/** Grasbüschel: drei schmale, schräg gestellte Halme, unten dunkel, oben hell. */
function tuft(): THREE.BufferGeometry {
  if (tuftGeo) return tuftGeo;
  const blades: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const h = 0.3 + (i % 3) * 0.08;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.05, 0, 0, 0.05, 0, 0, 0.02 * Math.cos(a), h, 0.12], 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute([0.55, 0.7, 0.5, 0.55, 0.7, 0.5, 1.15, 1.15, 0.95], 3));
    g.rotateY(a);
    g.translate(Math.cos(a) * 0.08, 0, Math.sin(a) * 0.08);
    blades.push(g);
  }
  tuftGeo = mergeGeometries(blades);
  tuftGeo.computeVertexNormals();
  // Halme von oben beleuchten (sonst sind die Rückseiten schwarz).
  const n = tuftGeo.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return tuftGeo;
}

/** Blume: Stiel und ein kleiner Kranz aus Blütenblättern. */
function flower(): THREE.BufferGeometry {
  if (flowerGeo) return flowerGeo;
  const stem = new THREE.CylinderGeometry(0.015, 0.015, 0.32, 3, 1, true).translate(0, 0.16, 0).toNonIndexed();
  const head = new THREE.CircleGeometry(0.16, 6).rotateX(-Math.PI / 2).translate(0, 0.33, 0).toNonIndexed();
  const heart = new THREE.CircleGeometry(0.06, 5).rotateX(-Math.PI / 2).translate(0, 0.335, 0).toNonIndexed();
  const paint = (g: THREE.BufferGeometry, r: number, gg: number, b: number) => {
    const c = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < c.length; i += 3) c.set([r, gg, b], i);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.deleteAttribute('uv');
    return g;
  };
  // Blütenblätter weiss (werden pro Instanz eingefärbt), Stiel grün, Mitte gelb (gegen die Einfärbung verstärkt).
  flowerGeo = mergeGeometries([paint(stem, 0.25, 0.5, 0.2), paint(head, 1, 1, 1), paint(heart, 1.0, 0.85, 0.2)]);
  flowerGeo.computeVertexNormals();
  return flowerGeo;
}

/** Busch: drei Kugeln. */
function bush(): THREE.BufferGeometry {
  if (bushGeo) return bushGeo;
  bushGeo = mergeGeometries([
    new THREE.IcosahedronGeometry(0.75, 0).translate(0, 0.45, 0),
    new THREE.IcosahedronGeometry(0.55, 0).translate(0.6, 0.35, 0.2),
    new THREE.IcosahedronGeometry(0.5, 0).translate(-0.55, 0.3, -0.15),
  ]);
  return bushGeo;
}

let materials: { tuft: THREE.MeshLambertMaterial; flower: THREE.MeshLambertMaterial; bush: THREE.MeshLambertMaterial } | null = null;
function mats() {
  materials ??= {
    tuft: swayMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 0.25),
    flower: swayMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }), 0.3),
    bush: new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }),
  };
  return materials;
}

const FLOWER_COLORS = [0xffffff, 0xffe14d, 0xff7eb6, 0xb58cff, 0xff6a4d];

export function buildVegetation(t: Terrain, keepClear: readonly KeepClear[], seed: number, theme: BiomeTheme): THREE.Group {
  const group = new THREE.Group();
  group.name = 'vegetation';
  const free = (x: number, z: number) => keepClear.every((k) => Math.hypot(x - k.x, z - k.z) > k.r);
  const area = (t.maxX - t.minX) * (t.maxZ - t.minZ);
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const color = new THREE.Color();
  const tint = (range: HslRange, i: number, salt: number) =>
    color.setHSL(range[0] + (range[1] - range[0]) * hash2(i, salt, seed), range[2], range[3] + (range[4] - range[3]) * hash2(i, salt + 1, seed));

  const scatter = (count: number, salt: number, accept: (x: number, z: number, surface: string) => boolean) => {
    const out: { x: number; y: number; z: number; r: number; s: number }[] = [];
    for (let k = 0; out.length < count && k < count * 6; k++) {
      const x = t.minX + 1 + hash2(k, salt, seed) * (t.maxX - t.minX - 2);
      const z = t.minZ + 1 + hash2(k, salt + 1, seed) * (t.maxZ - t.minZ - 2);
      const surface = t.surfaceAt(x, z);
      if (!accept(x, z, surface) || !free(x, z)) continue;
      out.push({ x, y: t.heightAt(x, z), z, r: hash2(k, salt + 2, seed) * Math.PI * 2, s: 0.7 + hash2(k, salt + 3, seed) * 0.8 });
    }
    return out;
  };

  // Gras: viel im Rough, ein wenig am Rand des Fairways.
  // Feines (Gras, Blumen) heisst "fine": bei vielen Kacheln blendet CourseView es aus.
  const tufts = scatter(Math.round(Math.min(6000, area / 3) * theme.grass.amount), 10, (_x, _z, s) => s === 'rough');
  if (tufts.length > 0) {
    const mesh = new THREE.InstancedMesh(
      tuft(),
      mats().tuft,
      tufts.length,
    );
    tufts.forEach((p, i) => {
      quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.r);
      matrix.compose(pos.set(p.x, p.y - 0.03, p.z), quat, scale.set(p.s, p.s * (0.8 + (i % 5) * 0.12), p.s));
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, tint(theme.grass.hsl, i, 1));
    });
    mesh.receiveShadow = true;
    mesh.name = 'fine';
    group.add(mesh);
  }

  // Blumen in Gruppen: nur dort, wo ein Rauschen "Wiese" sagt.
  const flowers = scatter(theme.flowers ? Math.min(1000, Math.round(area / 20)) : 0, 20, (x, z, s) => s === 'rough' && hash2(Math.floor(x / 9), Math.floor(z / 9), seed + 4) < 0.35);
  if (flowers.length > 0) {
    const mesh = new THREE.InstancedMesh(flower(), mats().flower, flowers.length);
    flowers.forEach((p, i) => {
      quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.r);
      matrix.compose(pos.set(p.x, p.y - 0.02, p.z), quat, scale.set(p.s, p.s, p.s));
      mesh.setMatrixAt(i, matrix);
      const patch = Math.floor(hash2(Math.floor(p.x / 9), Math.floor(p.z / 9), seed + 9) * FLOWER_COLORS.length);
      mesh.setColorAt(i, color.setHex(FLOWER_COLORS[(patch + (i % 7 === 0 ? 1 : 0)) % FLOWER_COLORS.length]));
    });
    mesh.name = 'fine';
    group.add(mesh);
  }

  // Büsche am Rand des Platzes und im Rough.
  const bushes = scatter(Math.round(Math.min(140, area / 260) * theme.bushes.amount), 30, (x, z, s) => s === 'rough' && t.edgeDistance(x, z) < 12);
  if (bushes.length > 0) {
    const mesh = new THREE.InstancedMesh(bush(), mats().bush, bushes.length);
    bushes.forEach((p, i) => {
      quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.r);
      matrix.compose(pos.set(p.x, p.y - 0.1, p.z), quat, scale.set(p.s, p.s * 0.85, p.s));
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, tint(theme.bushes.hsl, i, 5));
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Gemeinsame Geometrien nicht mit dem Loch entsorgen.
  for (const child of group.children) child.userData.shared = true;
  return group;
}
