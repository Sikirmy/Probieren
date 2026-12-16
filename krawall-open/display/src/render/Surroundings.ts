// Landschaft rund um den Platz: Der Rand des Lochs geht nahtlos in Wiesen über, dahinter Hügel mit Wald und
// am Horizont Berge. Nur Grafik – die Simulation kennt nur das Loch selbst. Alles instanziert bzw. in einem
// Mesh, damit acht Kacheln nicht leiden.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, hash2, lerp, smoothstep, valueNoise2D } from '@krawall/shared';
import type { Terrain } from '@krawall/shared';
import type { BiomeTheme } from './biome';
import { plantTrees, type TreeSpot } from './trees';
import { buildIsland } from './islands';
import { toy } from './toon';

/** Wie weit die Landschaft über den Platz hinaus reicht (m). */
const EXTENT = 420;
const CELL = 9;

/** Abstand eines Punkts zum Rechteck des Platzes (0 = auf dem Platz). */
function outside(t: Terrain, x: number, z: number): number {
  const dx = Math.max(t.minX - x, 0, x - t.maxX);
  const dz = Math.max(t.minZ - z, 0, z - t.maxZ);
  return Math.hypot(dx, dz);
}

/** Höhe der Landschaft rund um den Platz (auf dem Platz: Rand des Geländes). */
export function surroundingsHeight(t: Terrain, waterLevel: number | null, theme: BiomeTheme): (x: number, z: number) => number {
  const floor = (waterLevel ?? -Infinity) + 0.6;
  return (x: number, z: number): number => {
    const d = outside(t, x, z);
    const edge = t.heightAt(clamp(x, t.minX, t.maxX), clamp(z, t.minZ, t.maxZ));
    const base = Math.max(edge, floor);
    // Erst eine flache Wiese, dann sanfte Hügel, nach aussen höher.
    const rise = smoothstep(6, 70, d);
    const hills = theme.land.hills * (valueNoise2D(x / 55, z / 55, 11) * 0.5 + 0.5) * 16 + (valueNoise2D(x / 21, z / 21, 4) * 0.5 + 0.5) * 4;
    const far = smoothstep(120, EXTENT, d) * 38;
    if (theme.land.sea) {
      // Am Strand: hinter einem Sandstreifen fällt das Land ins Meer, nur hier und da ragt eine Insel heraus.
      const sea = waterLevel ?? edge - 2;
      const isle = smoothstep(0.6, 0.78, valueNoise2D(x / 70, z / 70, 13) * 0.5 + 0.5);
      const top = sea - 5 + isle * (7 + hills * 0.8);
      return lerp(d < 0.01 ? edge : base, top, smoothstep(4, 40, d));
    }
    return lerp(d < 0.01 ? edge : base, base + hills + far, rise);
  };
}

/** Freizuhaltende Kreise (Wahrzeichen) für den Wald rund um den Platz. */
export interface KeepOut {
  x: number;
  z: number;
  r: number;
}

export function buildSurroundings(t: Terrain, waterLevel: number | null, theme: BiomeTheme, keepOut: readonly KeepOut[] = []): THREE.Group {
  const group = new THREE.Group();
  group.name = 'surroundings';
  const minX = t.minX - EXTENT;
  const minZ = t.minZ - EXTENT;
  const nx = Math.ceil((t.maxX - t.minX + EXTENT * 2) / CELL);
  const nz = Math.ceil((t.maxZ - t.minZ + EXTENT * 2) / CELL);
  const height = surroundingsHeight(t, waterLevel, theme);

  // Gitter ohne die Zellen, die ganz auf dem Platz liegen (ein Rand bleibt, damit keine Lücke entsteht).
  const positions: number[] = [];
  const colors: number[] = [];
  const meadow = new THREE.Color(theme.land.near);
  const hill = new THREE.Color(theme.land.hill);
  const distant = new THREE.Color(theme.land.far);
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
        if (theme.land.sea) {
          // Inseln im Meer: Sandsaum am Wasser, darüber grün.
          const cy = (tris[k][1] + tris[k + 1][1] + tris[k + 2][1]) / 3;
          c.copy(meadow).lerp(hill, smoothstep(1.2, 3, cy - (waterLevel ?? 0)) * smoothstep(8, 30, dist));
        }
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
  const spots: TreeSpot[] = [];
  const wanted = Math.round(600 * theme.land.forest);
  for (let k = 0; spots.length < wanted && k < 6000; k++) {
    const x = minX + hash2(k, 1, 77) * (nx * CELL);
    const z = minZ + hash2(k, 2, 77) * (nz * CELL);
    const d = outside(t, x, z);
    if (d < 14 || d > EXTENT - 40) continue;
    if (keepOut.some((k) => (x - k.x) ** 2 + (z - k.z) ** 2 < k.r * k.r)) continue;
    if (theme.land.sea && height(x, z) < (waterLevel ?? 0) + 1.6) continue;
    const density = smoothstep(14, 40, d) * (1 - smoothstep(200, EXTENT, d) * 0.7);
    if (valueNoise2D(x / 40, z / 40, 9) * 0.5 + 0.5 > density + 0.25) continue;
    spots.push({ x, y: height(x, z), z, s: 1.1 + hash2(k, 3, 77) * 0.9, r: hash2(k, 4, 77) * Math.PI * 2 });
  }
  // Nahe Bäume zuerst: Bei vielen Kacheln zeichnet CourseView nur die vordere Hälfte (InstancedMesh.count).
  spots.sort((a, b) => outside(t, a.x, a.z) - outside(t, b.x, b.z));
  for (const mesh of plantTrees(spots, theme, 0.2, 'far')) {
    mesh.castShadow = false;
    mesh.name = 'forest';
    group.add(mesh);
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
    const r0 = h * (0.9 + hash2(i, 4, 3) * 0.6);
    // Runde Kuppenberge wie aus Knete; in der Wüste flache, oben abgerundete Tafelberge.
    const cone = theme.land.mesas ? mesaGeometry(r0 * 0.7, h * 0.75) : hillGeometry(r0, h, 0.35 + hash2(i, 6, 3) * 0.3);
    cone.rotateY(hash2(i, 5, 3) * Math.PI);
    cone.translate(cxm + Math.cos(a) * r, -10, czm + Math.sin(a) * r);
    peaks.push(cone);
  }
  const mountains = new THREE.Mesh(
    mergeGeometries(peaks),
    new THREE.MeshLambertMaterial({ color: theme.land.mountain, emissive: theme.land.mountainGlow, emissiveIntensity: 0.45 }),
  );
  mountains.name = 'mountains';
  group.add(mountains);

  // Schwebende Inseln am Himmel rund um den Platz, manche mit Wasserfall.
  const fall = new THREE.MeshBasicMaterial({ color: theme.water.lava ? 0xff8a3a : 0xe6f8ff, transparent: true, opacity: 0.7, depthWrite: false, fog: true, side: THREE.DoubleSide });
  const bushMat = toy(theme.trees.kinds[0] === 'cactus' ? 0x4caf50 : 0x4fb43c, { rim: 0.3 });
  for (let i = 0, placed = 0; placed < 9 && i < 80; i++) {
    const a = hash2(i, 1, 41) * Math.PI * 2;
    const reach = Math.max(t.maxX - t.minX, t.maxZ - t.minZ) / 2;
    const r = reach * 0.6 + 40 + hash2(i, 2, 41) * 140;
    const x = cxm + Math.cos(a) * r;
    const z = czm + Math.sin(a) * r;
    if (outside(t, x, z) < 30) continue;
    if (keepOut.some((k) => (x - k.x) ** 2 + (z - k.z) ** 2 < (k.r + 15) ** 2)) continue;
    placed++;
    const radius = 5 + hash2(i, 3, 41) * 9;
    const island = buildIsland(radius, 2, theme, 'rough', i * 7 + 3);
    const y = height(x, z) + 26 + hash2(i, 4, 41) * 40;
    island.position.set(x, y, z);
    island.rotation.y = hash2(i, 5, 41) * Math.PI * 2;
    for (let b = 0; b < 3; b++) {
      const bush = new THREE.Mesh(new THREE.SphereGeometry(radius * (0.18 + hash2(i, b, 6) * 0.12), 14, 10), bushMat);
      const ba = b * 2.1 + hash2(i, b, 7);
      bush.position.set(Math.cos(ba) * radius * 0.5, 1, Math.sin(ba) * radius * 0.5);
      island.add(bush);
    }
    if (i % 3 === 0) {
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(radius * 0.3, 40), fall);
      sheet.position.set(radius * 0.92, -19, 0);
      sheet.rotation.y = Math.PI / 2;
      island.add(sheet);
    }
    island.traverse((o) => (o.castShadow = false));
    island.name = 'sky-island';
    group.add(island);
  }
  return group;
}

/** Kuppenberg: Drehkörper mit runder Kuppe (`round` = wie stumpf, 0–1). Fuss auf y = 0. */
function hillGeometry(radius: number, height: number, round: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    // Glockenform: unten flach auslaufend, oben gewölbt.
    const y = height * (1 - Math.pow(t, 2 + round * 2));
    pts.push(new THREE.Vector2(Math.max(0.01, radius * t), y));
  }
  pts.reverse();
  const g = new THREE.LatheGeometry(pts, 18);
  g.deleteAttribute('uv');
  return g;
}

/** Tafelberg: steile Flanke, oben flach mit abgerundeter Kante. */
function mesaGeometry(radius: number, height: number): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.01, height),
    new THREE.Vector2(radius * 0.55, height),
    new THREE.Vector2(radius * 0.64, height * 0.97),
    new THREE.Vector2(radius * 0.7, height * 0.85),
    new THREE.Vector2(radius * 0.78, height * 0.45),
    new THREE.Vector2(radius, 0),
  ].reverse();
  const g = new THREE.LatheGeometry(pts, 12);
  g.deleteAttribute('uv');
  return g;
}
