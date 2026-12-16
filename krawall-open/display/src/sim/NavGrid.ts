// Wegenetz für Bots: Raster (1 m) über dem Loch mit begehbaren Zellen und Wegsuche (A*).
// Begehbar heisst: im Feld, über Wasser (auch Stege und Brücken), nicht zu steil, kein Baum oder Fels.

import type { Vec2 } from '@krawall/shared';
import type { SimWorld } from './SimWorld';

const CELL = 1;
/** Grösster Höhenunterschied zwischen zwei benachbarten Zellen, den ein Golfer noch läuft. */
const MAX_STEP = 0.55;
/** Zellen dieses Abstands zu Wasser/Hindernissen kosten mehr – Wege halten sich so von Kanten fern. */
const EDGE_COST = [0, 2.6, 1.5, 1.15];
const SQRT2 = Math.SQRT2;

export class NavGrid {
  readonly nx: number;
  readonly nz: number;
  readonly minX: number;
  readonly minZ: number;
  /** Höhe des obersten festen Bodens in der Zellmitte (auch Stege und Brücken). */
  readonly height: Float32Array;
  readonly walkable: Uint8Array;
  /** Abstand zur nächsten nicht begehbaren Zelle in Zellen, gedeckelt auf 4. */
  readonly clearance: Uint8Array;
  /** Abstand zum nächsten Wasser bzw. Feldrand in Zellen, gedeckelt auf 9 (Bäume und Felsen zählen hier nicht). */
  readonly hazard: Uint8Array;

  private readonly g: Float32Array;
  private readonly f: Float32Array;
  private readonly from: Int32Array;
  private readonly state: Uint8Array;
  private readonly heap: number[] = [];

  constructor(sim: SimWorld) {
    const t = sim.terrain;
    this.minX = t.minX;
    this.minZ = t.minZ;
    this.nx = Math.round((t.maxX - t.minX) / CELL);
    this.nz = Math.round((t.maxZ - t.minZ) / CELL);
    const size = this.nx * this.nz;
    this.height = new Float32Array(size);
    this.walkable = new Uint8Array(size);
    this.clearance = new Uint8Array(size);
    this.hazard = new Uint8Array(size);
    this.g = new Float32Array(size);
    this.f = new Float32Array(size);
    this.from = new Int32Array(size);
    this.state = new Uint8Array(size);

    const water = sim.hole.waterLevel;
    for (let j = 0; j < this.nz; j++) {
      for (let i = 0; i < this.nx; i++) {
        const x = this.minX + (i + 0.5) * CELL;
        const z = this.minZ + (j + 0.5) * CELL;
        const y = sim.groundY(x, z, true);
        const index = j * this.nx + i;
        this.height[index] = y;
        this.walkable[index] = t.inBounds(x, z, 2) && (water === null || y > water + 0.3) && y > sim.hole.killY + 1 ? 1 : 0;
      }
    }
    // Wie weit ist es von jeder Zelle bis zum Wasser? (Bots lassen ihren Ball ungern am Ufer liegen.)
    this.distanceField(this.hazard, 9);
    // Bäume und Felsen sperren die Zellen unter sich (mit etwas Luft für den Golfer).
    for (const s of sim.scatter) {
      const r = (s.kind === 'tree' ? 0.32 : 0.85) * s.scale + 0.7;
      const i0 = Math.max(0, Math.floor((s.x - r - this.minX) / CELL));
      const i1 = Math.min(this.nx - 1, Math.floor((s.x + r - this.minX) / CELL));
      const j0 = Math.max(0, Math.floor((s.z - r - this.minZ) / CELL));
      const j1 = Math.min(this.nz - 1, Math.floor((s.z + r - this.minZ) / CELL));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const dx = this.minX + (i + 0.5) * CELL - s.x;
          const dz = this.minZ + (j + 0.5) * CELL - s.z;
          if (dx * dx + dz * dz <= r * r) this.walkable[j * this.nx + i] = 0;
        }
      }
    }
    this.distanceField(this.clearance, 4);
  }

  /**
   * Abstand jeder Zelle zur nächsten derzeit gesperrten Zelle, gedeckelt auf `max`
   * (Breitensuche von allen gesperrten Zellen aus).
   */
  private distanceField(out: Uint8Array, max: number): void {
    const { nx, nz, walkable } = this;
    const clearance = out;
    clearance.fill(max);
    let frontier: number[] = [];
    for (let k = 0; k < walkable.length; k++) {
      if (!walkable[k]) {
        clearance[k] = 0;
        frontier.push(k);
      }
    }
    for (let d = 1; d < max && frontier.length > 0; d++) {
      const next: number[] = [];
      for (const k of frontier) {
        const i = k % nx;
        const j = (k - i) / nx;
        for (let dj = -1; dj <= 1; dj++) {
          for (let di = -1; di <= 1; di++) {
            const ni = i + di;
            const nj = j + dj;
            if (ni < 0 || nj < 0 || ni >= nx || nj >= nz) continue;
            const n = nj * nx + ni;
            if (clearance[n] > d) {
              clearance[n] = d;
              next.push(n);
            }
          }
        }
      }
      frontier = next;
    }
  }

  private indexAt(x: number, z: number): number {
    const i = Math.floor((x - this.minX) / CELL);
    const j = Math.floor((z - this.minZ) / CELL);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return -1;
    return j * this.nx + i;
  }

  private center(index: number): Vec2 {
    const i = index % this.nx;
    return { x: this.minX + (i + 0.5) * CELL, z: this.minZ + ((index - i) / this.nx + 0.5) * CELL };
  }

  isWalkable(x: number, z: number): boolean {
    const index = this.indexAt(x, z);
    return index >= 0 && this.walkable[index] === 1;
  }

  /** Abstand zur nächsten gesperrten Zelle (0 = selbst gesperrt oder ausserhalb, höchstens 4). */
  clearanceAt(x: number, z: number): number {
    const index = this.indexAt(x, z);
    return index >= 0 ? this.clearance[index] : 0;
  }

  /** Abstand zum nächsten Wasser bzw. Feldrand in Metern (0 = im Wasser oder ausserhalb, höchstens 9). */
  hazardAt(x: number, z: number): number {
    const index = this.indexAt(x, z);
    return index >= 0 ? this.hazard[index] : 0;
  }

  /** Bodenhöhe an (x, z); ausserhalb des Rasters -Infinity. */
  heightAt(x: number, z: number): number {
    const index = this.indexAt(x, z);
    return index >= 0 ? this.height[index] : -Infinity;
  }

  /** Nächste begehbare Zelle im Umkreis (Index) oder -1. */
  private nearest(x: number, z: number, radius: number): number {
    const start = this.indexAt(x, z);
    if (start >= 0 && this.walkable[start]) return start;
    const ci = Math.floor((x - this.minX) / CELL);
    const cj = Math.floor((z - this.minZ) / CELL);
    let best = -1;
    let bestD = Infinity;
    for (let dj = -radius; dj <= radius; dj++) {
      for (let di = -radius; di <= radius; di++) {
        const i = ci + di;
        const j = cj + dj;
        if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) continue;
        const index = j * this.nx + i;
        const d = di * di + dj * dj;
        if (this.walkable[index] && d < bestD) {
          bestD = d;
          best = index;
        }
      }
    }
    return best;
  }

  /** Kann man zwischen zwei Nachbarzellen laufen? (beide begehbar, Höhenunterschied klein genug) */
  private passable(a: number, b: number, diagonal: boolean): boolean {
    return this.walkable[b] === 1 && Math.abs(this.height[a] - this.height[b]) <= (diagonal ? MAX_STEP * SQRT2 : MAX_STEP);
  }

  /**
   * Weg von (sx, sz) nach (tx, tz) als Liste von Punkten (Zellmitten, am Ende das Ziel selbst).
   * null, wenn es keinen Weg gibt. Start und Ziel dürfen knapp neben begehbarem Boden liegen.
   */
  findPath(sx: number, sz: number, tx: number, tz: number): Vec2[] | null {
    const start = this.nearest(sx, sz, 4);
    const goal = this.nearest(tx, tz, 4);
    if (start < 0 || goal < 0) return null;
    const { nx, nz, g, f, from, state, heap } = this;
    state.fill(0);
    heap.length = 0;
    const gi = goal % nx;
    const gj = (goal - gi) / nx;
    const h = (index: number) => {
      const i = index % nx;
      return Math.hypot(i - gi, (index - i) / nx - gj) * CELL;
    };
    g[start] = 0;
    f[start] = h(start);
    from[start] = -1;
    state[start] = 1;
    this.push(start);

    while (heap.length > 0) {
      const current = this.pop();
      if (current === goal) break;
      if (state[current] === 2) continue;
      state[current] = 2;
      const i = current % nx;
      const j = (current - i) / nx;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (di === 0 && dj === 0) continue;
          const ni = i + di;
          const nj = j + dj;
          if (ni < 0 || nj < 0 || ni >= nx || nj >= nz) continue;
          const n = nj * nx + ni;
          if (state[n] === 2) continue;
          const diagonal = di !== 0 && dj !== 0;
          if (!this.passable(current, n, diagonal)) continue;
          // Nicht diagonal um eine Ecke schneiden.
          if (diagonal && (!this.walkable[j * nx + ni] || !this.walkable[nj * nx + i])) continue;
          const cost = g[current] + (diagonal ? SQRT2 : 1) * CELL * (EDGE_COST[this.clearance[n]] ?? 1);
          if (state[n] === 1 && cost >= g[n]) continue;
          g[n] = cost;
          f[n] = cost + h(n);
          from[n] = current;
          state[n] = 1;
          this.push(n);
        }
      }
    }
    if (goal !== start && state[goal] === 0) return null;

    const path: Vec2[] = [];
    for (let k = goal; k !== -1; k = from[k]) path.push(this.center(k));
    path.reverse();
    // Das genaue Ziel anhängen, wenn es selbst begehbar ist (sonst endet der Weg in der nächsten Zelle).
    if (this.indexAt(tx, tz) === goal) path[path.length - 1] = { x: tx, z: tz };
    return path;
  }

  /**
   * Freie Sicht für einen Golfer: Auf der ganzen Strecke begehbar, ohne Stufe und nicht näher an
   * Kanten als an den Endpunkten (auf einem Steg darf die Linie dem Steg folgen).
   */
  lineClear(ax: number, az: number, bx: number, bz: number): boolean {
    const a = this.indexAt(ax, az);
    const b = this.indexAt(bx, bz);
    if (a < 0 || b < 0 || !this.walkable[b]) return false;
    const minClear = Math.min(2, this.clearance[a] || 1, this.clearance[b]);
    const length = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(length / 0.5));
    let previous = this.walkable[a] ? this.height[a] : this.height[b];
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const index = this.indexAt(ax + (bx - ax) * t, az + (bz - az) * t);
      if (index < 0 || !this.walkable[index] || this.clearance[index] < minClear) return false;
      if (Math.abs(this.height[index] - previous) > MAX_STEP) return false;
      previous = this.height[index];
    }
    return true;
  }

  // ── Binärer Heap über f ──

  private push(index: number): void {
    const { heap, f } = this;
    let k = heap.length;
    heap.push(index);
    while (k > 0) {
      const parent = (k - 1) >> 1;
      if (f[heap[parent]] <= f[index]) break;
      heap[k] = heap[parent];
      k = parent;
    }
    heap[k] = index;
  }

  private pop(): number {
    const { heap, f } = this;
    const top = heap[0];
    const last = heap.pop() as number;
    const n = heap.length;
    if (n > 0) {
      let k = 0;
      for (;;) {
        let child = 2 * k + 1;
        if (child >= n) break;
        if (child + 1 < n && f[heap[child + 1]] < f[heap[child]]) child++;
        if (f[heap[child]] >= f[last]) break;
        heap[k] = heap[child];
        k = child;
      }
      heap[k] = last;
    }
    return top;
  }
}
