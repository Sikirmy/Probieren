// Landschaft rund um den Platz: Der Rand des Lochs geht nahtlos in Wiesen über, dahinter Hügel mit Wald und
// am Horizont Berge. Nur Grafik – die Simulation kennt nur das Loch selbst. Alles instanziert bzw. in einem
// Mesh, damit acht Kacheln nicht leiden.

import * as THREE from 'three';
import { clamp, hash2, lerp, smoothstep, valueNoise2D } from '@krawall/shared';
import type { Terrain } from '@krawall/shared';
import { SURFACE_COLORS } from './palette';
import { treeGeometries } from './trees';

/** Wie weit die Landschaft über den Platz hinaus reicht (m). */
const EXTENT = 420;
const CELL = 9;

/** Abstand eines Punkts zum Rechteck des Platzes (0 = auf dem Platz). */
function outside(t: Terrain, x: number, z: number): number {
  const dx = Math.max(t.minX - x, 0, x - t.maxX);
  const dz = Math.max(t.minZ - z, 0, z - t.maxZ);
  return Math.hypot(dx, dz);
}

export function buildSurroundings(t: Terrain, waterLevel: number | null): THREE.Group {
  const group = new THREE.Group();
  group.name = 'surroundings';
  const minX = t.minX - EXTENT;
  const minZ = t.minZ - EXTENT;
  const nx = Math.ceil((t.maxX - t.minX + EXTENT * 2) / CELL);
  const nz = Math.ceil((t.maxZ - t.minZ + EXTENT * 2) / CELL);
  const floor = (waterLevel ?? -Infinity) + 0.6;

  const height = (x: number, z: number): number => {
    const d = outside(t, x, z);
    const edge = t.heightAt(clamp(x, t.minX, t.maxX), clamp(z, t.minZ, t.maxZ));
    const base = Math.max(edge, floor);
    // Erst eine flache Wiese, dann sanfte Hügel, nach aussen höher.
    const rise = smoothstep(6, 70, d);
    const hills = (valueNoise2D(x / 55, z / 55, 11) * 0.5 + 0.5) * 16 + (valueNoise2D(x / 21, z / 21, 4) * 0.5 + 0.5) * 4;
    const far = smoothstep(120, EXTENT, d) * 38;
    return lerp(d < 0.01 ? edge : base, base + hills + far, rise);
  };

  // Gitter ohne die Zellen, die ganz auf dem Platz liegen (ein Rand bleibt, damit keine Lücke entsteht).
  const positions: number[] = [];
  const colors: number[] = [];
  const meadow = new THREE.Color(SURFACE_COLORS.rough);
  const hill = new THREE.Color(0x4f9b45);
  const distant = new THREE.Color(0x7fb486);
  const c = new THREE.Color();
  const corner = (i: number, j: number) => {
    const x = minX + i * CELL;
    const z = minZ + j * CELL;
    return [x, height(x, z), z] as const;
  };
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x0 = minX + i * CELL;
      const z0 = minZ + j * CELL;
      // Liegt die Zelle ganz im Platz (mit etwas Abstand), wird sie nicht gebraucht.
      if (x0 > t.minX + 2 && x0 + CELL < t.maxX - 2 && z0 > t.minZ + 2 && z0 + CELL < t.maxZ - 2) continue;
      const a = corner(i, j);
      const b = corner(i + 1, j);
      const cc = corner(i + 1, j + 1);
      const d = corner(i, j + 1);
      const tris = (i + j) % 2 === 0 ? [a, d, cc, a, cc, b] : [a, d, b, b, d, cc];
      for (let k = 0; k < 6; k += 3) {
        const cx = (tris[k][0] + tris[k + 1][0] + tris[k + 2][0]) / 3;
        const cz = (tris[k][2] + tris[k + 1][2] + tris[k + 2][2]) / 3;
        const dist = outside(t, cx, cz);
        c.copy(meadow).lerp(hill, smoothstep(10, 80, dist)).lerp(distant, smoothstep(150, EXTENT, dist));
        c.offsetHSL(0, 0, (hash2(i * 2 + k, j, 5) - 0.5) * 0.05);
        for (let v = 0; v < 3; v++) {
          positions.push(tris[k + v][0], tris[k + v][1], tris[k + v][2]);
          colors.push(c.r, c.g, c.b);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  // Leicht unter den Platz, damit am Rand das echte Gelände gewinnt.
  geometry.translate(0, -0.05, 0);
  const ground = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }));
  ground.receiveShadow = true;
  ground.name = 'surroundings-ground';
  group.add(ground);

  // Wald: dichter nahe am Platz, lichter in der Ferne. Keine Bäume direkt am Rand (Sicht aufs Loch).
  const spots: { x: number; y: number; z: number; s: number; r: number; kind: number }[] = [];
  for (let k = 0; spots.length < 600 && k < 6000; k++) {
    const x = minX + hash2(k, 1, 77) * (nx * CELL);
    const z = minZ + hash2(k, 2, 77) * (nz * CELL);
    const d = outside(t, x, z);
    if (d < 14 || d > EXTENT - 40) continue;
    const density = smoothstep(14, 40, d) * (1 - smoothstep(200, EXTENT, d) * 0.7);
    if (valueNoise2D(x / 40, z / 40, 9) * 0.5 + 0.5 > density + 0.25) continue;
    spots.push({ x, y: height(x, z), z, s: 1.1 + hash2(k, 3, 77) * 0.9, r: hash2(k, 4, 77) * Math.PI * 2, kind: hash2(k, 5, 77) < 0.7 ? 0 : 1 });
  }
  // Nahe Bäume zuerst: Bei vielen Kacheln zeichnet CourseView nur die vordere Hälfte (InstancedMesh.count).
  spots.sort((a, b) => outside(t, a.x, a.z) - outside(t, b.x, b.z));
  const trees = treeGeometries();
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  for (const kind of [0, 1]) {
    const list = spots.filter((s) => s.kind === kind);
    if (list.length === 0) continue;
    const g = kind === 0 ? trees.pine : trees.round;
    const trunks = new THREE.InstancedMesh(g.trunk, trees.trunkMaterial, list.length);
    const crowns = new THREE.InstancedMesh(g.crown, trees.crownMaterial, list.length);
    list.forEach((s, i) => {
      quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.r);
      matrix.compose(new THREE.Vector3(s.x, s.y - 0.2, s.z), quat, new THREE.Vector3(s.s, s.s, s.s));
      trunks.setMatrixAt(i, matrix);
      crowns.setMatrixAt(i, matrix);
      crowns.setColorAt(i, c.setHSL(kind === 0 ? 0.37 + hash2(i, 2, 5) * 0.05 : 0.27 + hash2(i, 2, 5) * 0.06, 0.5, 0.27 + hash2(i, 9, 1) * 0.1));
    });
    trunks.userData.shared = crowns.userData.shared = true;
    trunks.name = crowns.name = 'forest';
    group.add(trunks, crowns);
  }

  // Berge am Horizont: blasse Kegel, die im Dunst stehen.
  const peaks: THREE.BufferGeometry[] = [];
  const cxm = (t.minX + t.maxX) / 2;
  const czm = (t.minZ + t.maxZ) / 2;
  const reach = Math.max(t.maxX - t.minX, t.maxZ - t.minZ) / 2 + EXTENT + 60;
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + hash2(i, 1, 3) * 0.2;
    const r = reach + hash2(i, 2, 3) * 120;
    const h = 90 + hash2(i, 3, 3) * 110;
    const cone = new THREE.ConeGeometry(h * (0.9 + hash2(i, 4, 3) * 0.6), h, 6 + (i % 3));
    cone.rotateY(hash2(i, 5, 3) * Math.PI);
    cone.translate(cxm + Math.cos(a) * r, h / 2 - 10, czm + Math.sin(a) * r);
    peaks.push(cone.toNonIndexed());
  }
  const mountains = new THREE.Mesh(
    mergeAll(peaks),
    new THREE.MeshLambertMaterial({ color: 0x8fb7c9, emissive: 0x9cc6da, emissiveIntensity: 0.45, flatShading: true }),
  );
  mountains.name = 'mountains';
  group.add(mountains);
  return group;
}

function mergeAll(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let count = 0;
  for (const g of list) count += g.attributes.position.count;
  const pos = new Float32Array(count * 3);
  let o = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array as Float32Array, o);
    o += g.attributes.position.count * 3;
    g.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.computeVertexNormals();
  return merged;
}
