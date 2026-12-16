// Terrain-Generator: macht aus den Terrain-Operationen einer Loch-Datei ein Höhenraster mit
// Untergrund pro Dreieck. Reine Funktion ohne Abhängigkeiten – Display (Physik + Grafik),
// Minikarte und Tests benutzen exakt dasselbe Ergebnis.

import { DEG2RAD, clamp, lerp, mulberry32, smoothstep, valueNoise2D } from './math';
import type { Vec3 } from './math';
import { SURFACE_TYPES } from './models';
import type { HoleDef, MoverDef, ScatterDef, SurfaceType, TerrainOp } from './models';

const SURFACE_INDEX = new Map<SurfaceType, number>(SURFACE_TYPES.map((s, i) => [s, i]));

export interface TerrainMeshData {
  /** xyz je Rasterpunkt. */
  vertices: Float32Array;
  /** 3 Indizes je Dreieck, von oben gesehen gegen den Uhrzeigersinn. */
  indices: Uint32Array;
}

export interface ScatterInstance {
  kind: ScatterDef['kind'];
  x: number;
  y: number;
  z: number;
  scale: number;
  rot: number;
}

interface ShapeSample {
  /** Vorzeichenbehafteter Abstand zum Rand der Form (negativ = innen). */
  d: number;
  /** Zielhöhe an dieser Stelle (falls die Form eine Höhe setzt). */
  target: number | undefined;
}

function sampleShape(op: Exclude<TerrainOp, { op: 'noise' }>, x: number, z: number): ShapeSample {
  if (op.op === 'path') {
    let best = Infinity;
    let bestH: number | undefined = op.h;
    for (let i = 0; i < op.pts.length - 1; i++) {
      const a = op.pts[i];
      const b = op.pts[i + 1];
      const abx = b[0] - a[0];
      const abz = b[1] - a[1];
      const len2 = abx * abx + abz * abz;
      const t = len2 > 0 ? clamp(((x - a[0]) * abx + (z - a[1]) * abz) / len2, 0, 1) : 0;
      const dist = Math.hypot(x - (a[0] + abx * t), z - (a[1] + abz * t));
      if (dist < best) {
        best = dist;
        if (a[2] !== undefined && b[2] !== undefined) bestH = lerp(a[2], b[2], t);
      }
    }
    return { d: best - op.w / 2, target: bestH };
  }

  // Punkt ins lokale Koordinatensystem der Form drehen (gleiche Konvention wie rotation.y in Three.js).
  const rot = (op.rot ?? 0) * DEG2RAD;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const dx = x - op.x;
  const dz = z - op.z;
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;

  let d: number;
  if (op.op === 'ellipse') {
    const k = Math.hypot(lx / op.rx, lz / op.rz);
    d = k < 1e-6 ? -Math.min(op.rx, op.rz) : Math.hypot(lx, lz) * (1 - 1 / k);
  } else {
    const qx = Math.abs(lx) - op.w / 2;
    const qz = Math.abs(lz) - op.d / 2;
    d = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
  }

  let target = op.h;
  if (target !== undefined && op.slope) target += op.slope[0] * dx + op.slope[1] * dz;
  return { d, target };
}

export class Terrain {
  readonly nx: number;
  readonly nz: number;
  readonly cell: number;
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
  /** Höhe je Rasterpunkt, Index = j * (nx + 1) + i. */
  readonly heights: Float32Array;
  /** Untergrund-Index je Dreieck, Index = (j * nx + i) * 2 + (0 | 1). */
  readonly triSurface: Uint8Array;
  minHeight = Infinity;
  maxHeight = -Infinity;

  constructor(readonly hole: HoleDef) {
    const b = hole.bounds;
    this.cell = hole.cell;
    this.minX = b.minX;
    this.minZ = b.minZ;
    this.nx = Math.round((b.maxX - b.minX) / hole.cell);
    this.nz = Math.round((b.maxZ - b.minZ) / hole.cell);
    this.maxX = this.minX + this.nx * this.cell;
    this.maxZ = this.minZ + this.nz * this.cell;
    this.heights = new Float32Array((this.nx + 1) * (this.nz + 1));
    this.triSurface = new Uint8Array(this.nx * this.nz * 2);
    this.generate();
  }

  private generate(): void {
    const { hole, nx, nz, cell, heights, triSurface } = this;
    const stride = nx + 1;
    heights.fill(hole.base.height);
    triSurface.fill(SURFACE_INDEX.get(hole.base.surface)!);

    // 1) Höhen pro Rasterpunkt
    for (const op of hole.terrain) {
      for (let j = 0; j <= nz; j++) {
        const z = this.minZ + j * cell;
        for (let i = 0; i <= nx; i++) {
          const x = this.minX + i * cell;
          const idx = j * stride + i;
          if (op.op === 'noise') {
            heights[idx] += op.amp * valueNoise2D(x / op.scale, z / op.scale, op.seed);
            continue;
          }
          if (op.h === undefined && op.dh === undefined && !(op.op === 'path' && op.pts[0][2] !== undefined)) continue;
          const { d, target } = sampleShape(op, x, z);
          if (target !== undefined) {
            const blend = op.blend ?? 4;
            const w = d <= 0 ? 1 : blend > 0 ? 1 - smoothstep(0, blend, d) : 0;
            if (w > 0) heights[idx] = lerp(heights[idx], target, w);
          }
          if (op.dh !== undefined && d < 0) {
            heights[idx] += op.dh * smoothstep(0, op.blend ?? 3, -d);
          }
        }
      }
    }

    // 2) Randwall
    const border = hole.border;
    if (border) {
      for (let j = 0; j <= nz; j++) {
        for (let i = 0; i <= nx; i++) {
          const e = Math.min(i, nx - i, j, nz - j) * cell;
          if (e < border.width) {
            const t = 1 - e / border.width;
            heights[j * stride + i] += border.height * t * t;
          }
        }
      }
    }

    // 3) Untergrund pro Dreieck (am Schwerpunkt ausgewertet)
    const shapes = hole.terrain.filter(
      (op): op is Exclude<TerrainOp, { op: 'noise' }> => op.op !== 'noise' && op.surface !== undefined,
    );
    const water = SURFACE_INDEX.get('water')!;
    const baseSurface = SURFACE_INDEX.get(hole.base.surface)!;
    const shoreSurface = hole.shore ? SURFACE_INDEX.get(hole.shore.surface)! : -1;
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        for (let k = 0; k < 2; k++) {
          const [cx, cz, ch] = this.triCentroid(i, j, k);
          const tri = (j * nx + i) * 2 + k;
          let surface = baseSurface;
          for (const op of shapes) {
            if (sampleShape(op, cx, cz).d <= 0) surface = SURFACE_INDEX.get(op.surface!)!;
          }
          if (hole.waterLevel !== null) {
            if (ch < hole.waterLevel) surface = water;
            else if (hole.shore && surface === baseSurface && ch < hole.waterLevel + hole.shore.height) {
              surface = shoreSurface;
            }
          }
          triSurface[tri] = surface;
        }
      }
    }

    for (let i = 0; i < heights.length; i++) {
      if (heights[i] < this.minHeight) this.minHeight = heights[i];
      if (heights[i] > this.maxHeight) this.maxHeight = heights[i];
    }
  }

  /** Jede zweite Zelle hat die Diagonale andersherum – das ergibt ein ruhigeres Low-Poly-Muster. */
  private flipped(i: number, j: number): boolean {
    return ((i + j) & 1) === 1;
  }

  /** Eckpunkt-Indizes (in heights) der drei Ecken von Dreieck k der Zelle (i, j). */
  triCorners(i: number, j: number, k: number): [number, number, number] {
    const stride = this.nx + 1;
    const v00 = j * stride + i;
    const v10 = v00 + 1;
    const v01 = v00 + stride;
    const v11 = v01 + 1;
    if (this.flipped(i, j)) return k === 0 ? [v00, v01, v10] : [v10, v01, v11];
    return k === 0 ? [v00, v01, v11] : [v00, v11, v10];
  }

  private triCentroid(i: number, j: number, k: number): [number, number, number] {
    const stride = this.nx + 1;
    let x = 0;
    let z = 0;
    let h = 0;
    for (const v of this.triCorners(i, j, k)) {
      x += this.minX + (v % stride) * this.cell;
      z += this.minZ + Math.floor(v / stride) * this.cell;
      h += this.heights[v];
    }
    return [x / 3, z / 3, h / 3];
  }

  /** Zelle + lokale Koordinaten (0..1) + Dreieck für einen Punkt. */
  private locate(x: number, z: number): { i: number; j: number; u: number; v: number; k: number } {
    const fx = clamp((x - this.minX) / this.cell, 0, this.nx - 1e-6);
    const fz = clamp((z - this.minZ) / this.cell, 0, this.nz - 1e-6);
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const k = this.flipped(i, j) ? (u + v <= 1 ? 0 : 1) : v >= u ? 0 : 1;
    return { i, j, u, v, k };
  }

  /** Exakte Höhe der Dreiecksfläche an (x, z). */
  heightAt(x: number, z: number): number {
    const { i, j, u, v, k } = this.locate(x, z);
    const stride = this.nx + 1;
    const h = this.heights;
    const h00 = h[j * stride + i];
    const h10 = h[j * stride + i + 1];
    const h01 = h[(j + 1) * stride + i];
    const h11 = h[(j + 1) * stride + i + 1];
    if (this.flipped(i, j)) {
      return k === 0
        ? h00 + (h10 - h00) * u + (h01 - h00) * v
        : h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
    }
    return k === 0 ? h00 + (h11 - h01) * u + (h01 - h00) * v : h00 + (h10 - h00) * u + (h11 - h10) * v;
  }

  surfaceAt(x: number, z: number): SurfaceType {
    const { i, j, k } = this.locate(x, z);
    return SURFACE_TYPES[this.triSurface[(j * this.nx + i) * 2 + k]];
  }

  /** Flächennormale an (x, z), zeigt nach oben. */
  normalAt(x: number, z: number): Vec3 {
    const e = this.cell * 0.5;
    const dx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const dz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    const nx = -dx;
    const ny = 2 * e;
    const nz = -dz;
    const len = Math.hypot(nx, ny, nz);
    return { x: nx / len, y: ny / len, z: nz / len };
  }

  inBounds(x: number, z: number, margin = 0): boolean {
    return x >= this.minX + margin && x <= this.maxX - margin && z >= this.minZ + margin && z <= this.maxZ - margin;
  }

  /** Abstand zum nächsten Rand des Lochs. */
  edgeDistance(x: number, z: number): number {
    return Math.min(x - this.minX, this.maxX - x, z - this.minZ, this.maxZ - z);
  }

  /** Geometrie für Kollision und Grafik (identisch, damit Ball und Bild zusammenpassen). */
  buildMesh(): TerrainMeshData {
    const { nx, nz, cell } = this;
    const stride = nx + 1;
    const vertices = new Float32Array(stride * (nz + 1) * 3);
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const idx = j * stride + i;
        vertices[idx * 3] = this.minX + i * cell;
        vertices[idx * 3 + 1] = this.heights[idx];
        vertices[idx * 3 + 2] = this.minZ + j * cell;
      }
    }
    const indices = new Uint32Array(nx * nz * 6);
    let o = 0;
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        for (let k = 0; k < 2; k++) {
          const [a, b, c] = this.triCorners(i, j, k);
          indices[o++] = a;
          indices[o++] = b;
          indices[o++] = c;
        }
      }
    }
    return { vertices, indices };
  }
}

export function buildTerrain(hole: HoleDef): Terrain {
  return new Terrain(hole);
}

/** Startplatz `index` von `count` Spielern: nebeneinander, quer zur Blickrichtung des Abschlags. */
/**
 * Alle Item-Boxen eines Lochs: die einzelnen und die der Reihen. Reihen ohne `angle` liegen quer zur
 * Richtung aufs Loch, die Boxen im Abstand `spacing` (Standard 2,6 m) um die Mitte verteilt.
 */
export function itemBoxPositions(hole: HoleDef): { x: number; z: number; row: boolean }[] {
  const spots = hole.itemSpawns.map((s) => ({ x: s.x, z: s.z, row: false }));
  for (const row of hole.itemRows ?? []) {
    const yaw = row.angle !== undefined ? row.angle * DEG2RAD : Math.atan2(hole.hole.x - row.x, hole.hole.z - row.z) + Math.PI / 2;
    const spacing = row.spacing ?? 2.6;
    for (let i = 0; i < row.count; i++) {
      const offset = (i - (row.count - 1) / 2) * spacing;
      spots.push({ x: row.x + Math.sin(yaw) * offset, z: row.z + Math.cos(yaw) * offset, row: true });
    }
  }
  return spots;
}

export function teePosition(hole: HoleDef, terrain: Terrain, index: number, count: number): Vec3 & { yaw: number } {
  const yaw = hole.tee.yaw * DEG2RAD;
  const spacing = hole.tee.spacing ?? 1.6;
  const offset = (index - (count - 1) / 2) * spacing;
  // Rechts-Vektor zur Blickrichtung (sin yaw, cos yaw)
  const x = hole.tee.x - Math.cos(yaw) * offset;
  const z = hole.tee.z + Math.sin(yaw) * offset;
  return { x, y: terrain.heightAt(x, z), z, yaw };
}

/** Verteilt Bäume/Felsen deterministisch. Dieselbe Liste dient als Kollision und als Grafik. */
export function generateScatter(hole: HoleDef, terrain: Terrain): ScatterInstance[] {
  const out: ScatterInstance[] = [];
  const keepFree: { x: number; z: number; r: number }[] = [
    { x: hole.tee.x, z: hole.tee.z, r: 16 },
    { x: hole.hole.x, z: hole.hole.z, r: 8 },
    ...hole.checkpoints.map((p) => ({ x: p.x, z: p.z, r: 5 })),
    ...hole.itemSpawns.map((p) => ({ x: p.x, z: p.z, r: 3 })),
    ...hole.props.map((p) => ({ x: p.x, z: p.z, r: p.type === 'island' ? p.size[0] + 3 : Math.max(p.size[0], p.size[p.size.length - 1]) / 2 + 2 })),
    // Unter beweglichen Plattformen bleibt der Weg frei (Anfang, Mitte, Ende).
    ...(hole.movers ?? []).flatMap((m) =>
      [0, 0.5, 1].map((f) => ({ x: m.x + m.path[0] * f, z: m.z + m.path[2] * f, r: Math.max(m.size[0], m.size[2]) / 2 + 2 })),
    ),
  ];

  for (const rule of hole.scatter) {
    const rng = mulberry32(rule.seed);
    const allowed = new Set<SurfaceType>(rule.surfaces);
    let placed = 0;
    for (let attempt = 0; attempt < rule.count * 40 && placed < rule.count; attempt++) {
      const x = lerp(terrain.minX + 1.5, terrain.maxX - 1.5, rng());
      const z = lerp(terrain.minZ + 1.5, terrain.maxZ - 1.5, rng());
      const scale = lerp(rule.scale[0], rule.scale[1], rng());
      const rot = rng() * Math.PI * 2;
      if (!allowed.has(terrain.surfaceAt(x, z))) continue;
      const y = terrain.heightAt(x, z);
      if (hole.waterLevel !== null && y < hole.waterLevel + 0.4) continue;
      if (keepFree.some((k) => Math.hypot(x - k.x, z - k.z) < k.r)) continue;

      // Abstand zu Spielbahnen: Ringe aus Stichproben müssen komplett auf erlaubtem Untergrund liegen.
      let clear = true;
      for (let ring = 1; ring <= 2 && clear; ring++) {
        const r = (rule.clearance * ring) / 2;
        for (let a = 0; a < 8; a++) {
          const sx = x + Math.cos((a * Math.PI) / 4) * r;
          const sz = z + Math.sin((a * Math.PI) / 4) * r;
          if (terrain.inBounds(sx, sz) && !allowed.has(terrain.surfaceAt(sx, sz))) {
            clear = false;
            break;
          }
        }
      }
      if (!clear) continue;
      if (out.some((o) => Math.hypot(x - o.x, z - o.z) < rule.minSpacing)) continue;

      out.push({ kind: rule.kind, x, y, z, scale, rot });
      placed++;
    }
  }
  return out;
}

/**
 * Stand einer beweglichen Plattform zur Zeit t: 0 = Start, 1 = anderes Ende. Weiche Pendelbewegung
 * (Kosinus), damit sie an den Enden kurz verweilt – dort steigt man ein und aus.
 */
export function moverFraction(mover: MoverDef, t: number): number {
  const cycle = t / mover.period + (mover.phase ?? 0);
  return 0.5 - 0.5 * Math.cos(cycle * Math.PI * 2);
}

/** Mitte der Plattform zur Zeit t. */
export function moverPosition(mover: MoverDef, t: number): Vec3 {
  const f = moverFraction(mover, t);
  return { x: mover.x + mover.path[0] * f, y: mover.y + mover.path[1] * f, z: mover.z + mover.path[2] * f };
}
