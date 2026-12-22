// Das Marktviertel für die Tomatenschlacht: Häuser, Mauern und Deckung als Quader, dazu Strahlen, Zusammenstösse und
// Wegsuche. Angreifer kommen von Westen (-x), Verteidiger von Osten. Zwei Kochstellen: A im Norden, B im Süden.

export interface Block {
  k: 'haus' | 'mauer' | 'kiste' | 'fass' | 'stand' | 'brunnen' | 'podest' | 'karren' | 'turm' | 'kaese';
  x: number;
  z: number;
  /** Halbe Breite/Tiefe und Höhe. */
  w: number;
  d: number;
  h: number;
  /** Unterkante. */
  y?: number;
  r?: number;
}

export const HALF = { x: 23, z: 16.5 };

export const BLOCKS: readonly Block[] = (() => {
  const out: Block[] = [];
  const add = (k: Block['k'], x: number, z: number, w: number, d: number, h: number, y = 0, r = 0) => out.push({ k, x, z, w, d, h, y, r });
  // Zwei Häuserzeilen trennen Nordgasse, Mitte und Südgasse.
  add('haus', -4, -6, 5, 2.4, 6);
  add('haus', -4, 6, 5, 2.4, 6);
  add('haus', 15, 0, 1.9, 3.6, 5.5);
  add('turm', 6.4, 0, 1.15, 1.15, 9);
  // Mauern brechen die langen Sichtlinien.
  add('mauer', -14, 0, 0.35, 2.6, 2.5);
  add('mauer', -5, -14.2, 0.35, 2.3, 2.5);
  add('mauer', 3.6, -10.4, 0.35, 1.7, 2.5);
  add('mauer', -5.5, 14.2, 0.35, 2.3, 2.5);
  add('mauer', 3.4, 10.2, 0.35, 1.8, 2.5);
  add('mauer', 16.8, -9.6, 2.2, 0.35, 2.5);
  add('mauer', 16.8, 9.6, 2.2, 0.35, 2.5);
  add('mauer', -13, -9.4, 1.8, 0.35, 1.25);
  add('mauer', -13, 9.4, 1.8, 0.35, 1.25);
  add('brunnen', -4, 0, 1.3, 1.3, 1.15);
  // Kochstelle A: Kisten und eine Bühne
  add('kiste', 7.4, -8.6, 0.6, 0.6, 1.1);
  add('kiste', 7.4, -7.4, 0.6, 0.6, 1.1);
  add('kiste', 13.6, -9.0, 0.6, 0.6, 1.1);
  add('kiste', 9.2, -14.8, 0.6, 0.6, 1.1);
  add('kiste', 10.4, -14.9, 0.6, 0.6, 1.1);
  add('kiste', 9.8, -14.85, 0.6, 0.6, 1.1, 1.1);
  add('podest', 17.8, -14, 2.4, 1.9, 1.0);
  add('kiste', 14.8, -14.2, 0.6, 0.6, 0.55);
  // Kochstelle B: Karren und Fässer
  add('karren', 8.6, 14, 1.5, 0.8, 1.35);
  add('kiste', 13.4, 13.6, 0.6, 0.6, 1.1);
  add('kiste', 13.4, 14.8, 0.6, 0.6, 1.1);
  add('kiste', 13.4, 14.2, 0.6, 0.6, 1.1, 1.1);
  add('kiste', 7.2, 8.2, 0.6, 0.6, 1.1);
  for (const [x, z] of [[12.4, 7.9], [13.3, 8.1], [6.6, 10.4]]) add('fass', x, z, 0.42, 0.42, 1.05);
  // Marktstände als Deckung in den Gassen und in der Mitte
  add('stand', -11, -13.4, 1.5, 0.6, 1.1);
  add('stand', 0.4, -12.6, 1.5, 0.6, 1.1);
  add('stand', -11.4, 13.2, 1.5, 0.6, 1.1);
  add('stand', 0.2, 12.4, 1.5, 0.6, 1.1);
  add('stand', 10.6, -3.6, 0.6, 1.5, 1.1, 0, 1);
  add('stand', 10.6, 3.6, 0.6, 1.5, 1.1, 0, 1);
  add('kiste', 1.8, -2.2, 0.6, 0.6, 1.1);
  add('kiste', 1.6, 2.3, 0.6, 0.6, 1.1);
  add('kiste', -10.4, -2.4, 0.6, 0.6, 1.1);
  add('kiste', -10.6, 2.6, 0.6, 0.6, 1.1);
  for (const [x, z] of [[-17.4, -6.4], [-17.2, 6.8], [19.2, -6.2], [19.4, 6.4]]) add('fass', x, z, 0.42, 0.42, 1.05);
  return out;
})();

export interface Site {
  name: 'A' | 'B';
  x: number;
  z: number;
  r: number;
}
export const SITES: readonly Site[] = [{ name: 'A', x: 10.6, z: -11.4, r: 2.6 }, { name: 'B', x: 10.4, z: 11.2, r: 2.6 }];
/** Startplätze: Angreifer, Verteidiger. */
export const SPAWNS: readonly (readonly [number, number, number])[][] = [
  [[-20.5, -1.6, 1], [-20.5, 1.6, 1], [-21.5, -4.2, 1], [-21.5, 4.2, 1]],
  [[20.4, -1.6, -1], [20.4, 1.6, -1], [21.4, -4.2, -1], [21.4, 4.2, -1]],
];

const top = (b: Block) => (b.y ?? 0) + b.h;

/** Erster Treffer eines Strahls auf Häuser und Deckung (Abstand) oder `max`. */
export function ray(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, extra: readonly Block[] = []): { t: number; b: Block | null } {
  let best = max;
  let hit: Block | null = null;
  for (const list of [BLOCKS, extra]) {
    for (const b of list) {
      let lo = 0;
      let hi = best;
      const y0 = b.y ?? 0;
      if (Math.abs(dx) < 1e-7) {
        if (Math.abs(ox - b.x) > b.w) continue;
      } else {
        const p = (b.x - b.w - ox) / dx;
        const q = (b.x + b.w - ox) / dx;
        lo = Math.max(lo, Math.min(p, q));
        hi = Math.min(hi, Math.max(p, q));
        if (lo > hi) continue;
      }
      if (Math.abs(dz) < 1e-7) {
        if (Math.abs(oz - b.z) > b.d) continue;
      } else {
        const p = (b.z - b.d - oz) / dz;
        const q = (b.z + b.d - oz) / dz;
        lo = Math.max(lo, Math.min(p, q));
        hi = Math.min(hi, Math.max(p, q));
        if (lo > hi) continue;
      }
      if (Math.abs(dy) < 1e-7) {
        if (oy < y0 || oy > y0 + b.h) continue;
      } else {
        const p = (y0 - oy) / dy;
        const q = (y0 + b.h - oy) / dy;
        lo = Math.max(lo, Math.min(p, q));
        hi = Math.min(hi, Math.max(p, q));
        if (lo > hi) continue;
      }
      if (lo < best) {
        best = lo;
        hit = b;
      }
    }
  }
  // Boden und Aussenwände
  for (const [o, d, lim] of [[ox, dx, HALF.x], [oz, dz, HALF.z]]) {
    if (Math.abs(d) < 1e-7) continue;
    const t = (Math.sign(d) * lim - o) / d;
    if (t >= 0 && t < best) [best, hit] = [t, null];
  }
  if (dy < 0) {
    const t = -oy / dy;
    if (t < best) [best, hit] = [t, null];
  }
  return { t: best, b: hit };
}

export const R = 0.38;
/** So hohe Stufen geht man einfach hoch. */
const STEP = 0.42;

/** Boden unter den Füssen. */
export function floorAt(x: number, y: number, z: number, extra: readonly Block[] = []): number {
  let f = 0;
  for (const list of [BLOCKS, extra]) for (const b of list) if (Math.abs(x - b.x) < b.w + R * 0.7 && Math.abs(z - b.z) < b.d + R * 0.7 && top(b) <= y + STEP) f = Math.max(f, top(b));
  return f;
}

/** Schiebt einen Kreis aus allen Quadern heraus. Liefert, ob er irgendwo anstiess. */
export function collide(p: { x: number; y: number; z: number }, tall: number, extra: readonly Block[] = []): boolean {
  let hit = false;
  for (let i = 0; i < 2; i++) {
    for (const list of [BLOCKS, extra]) {
      for (const b of list) {
        if (top(b) <= p.y + STEP || (b.y ?? 0) >= p.y + tall) continue;
        const cx = Math.max(b.x - b.w, Math.min(b.x + b.w, p.x));
        const cz = Math.max(b.z - b.d, Math.min(b.z + b.d, p.z));
        let dx = p.x - cx;
        let dz = p.z - cz;
        const l = Math.hypot(dx, dz);
        if (l >= R) continue;
        hit = true;
        if (l > 1e-5) {
          dx /= l;
          dz /= l;
          p.x = cx + dx * R;
          p.z = cz + dz * R;
        } else {
          // Mitten drin: zur nächsten Seite hinaus
          const ex = b.w - Math.abs(p.x - b.x);
          const ez = b.d - Math.abs(p.z - b.z);
          if (ex < ez) p.x = b.x + Math.sign(p.x - b.x || 1) * (b.w + R);
          else p.z = b.z + Math.sign(p.z - b.z || 1) * (b.d + R);
        }
      }
    }
  }
  const [x, z] = [p.x, p.z];
  p.x = Math.max(-HALF.x + R, Math.min(HALF.x - R, p.x));
  p.z = Math.max(-HALF.z + R, Math.min(HALF.z - R, p.z));
  return hit || x !== p.x || z !== p.z;
}

// ── Wegsuche für Bots ──

const CELL = 0.5;
const NX = Math.round((HALF.x * 2) / CELL);
const NZ = Math.round((HALF.z * 2) / CELL);
const solid = new Uint8Array(NX * NZ);
/** Zellen dicht an der Wand kosten mehr, damit niemand an Ecken hängen bleibt. */
const cost = new Float32Array(NX * NZ);
const at = (x: number, z: number) => Math.max(0, Math.min(NZ - 1, Math.floor((z + HALF.z) / CELL))) * NX + Math.max(0, Math.min(NX - 1, Math.floor((x + HALF.x) / CELL)));
for (let j = 0; j < NZ; j++) {
  for (let i = 0; i < NX; i++) {
    const x = (i + 0.5) * CELL - HALF.x;
    const z = (j + 0.5) * CELL - HALF.z;
    let d = Math.min(HALF.x - Math.abs(x), HALF.z - Math.abs(z));
    for (const b of BLOCKS) if ((b.y ?? 0) < 1) d = Math.min(d, Math.hypot(Math.max(0, Math.abs(x - b.x) - b.w), Math.max(0, Math.abs(z - b.z) - b.d)));
    solid[j * NX + i] = d < R + 0.02 ? 1 : 0;
    cost[j * NX + i] = d < 0.8 ? 2.2 : d < 1.2 ? 1.3 : 1;
  }
}
const fields = new Map<number, Float32Array>();

/** Entfernungen aller Zellen zum Ziel (Dijkstra mit Eimern), gemerkt je Zielzelle. */
function field(x: number, z: number): Float32Array {
  let goal = at(x, z);
  if (solid[goal]) {
    // Ziel steht in einer Wand: nächste freie Zelle
    let best = 1e9;
    let to = goal;
    for (let k = 0; k < solid.length; k++) {
      if (solid[k]) continue;
      const d = Math.hypot((k % NX) - (goal % NX), Math.floor(k / NX) - Math.floor(goal / NX));
      if (d < best) [best, to] = [d, k];
    }
    goal = to;
  }
  let f = fields.get(goal);
  if (f) return f;
  f = new Float32Array(NX * NZ).fill(1e9);
  f[goal] = 0;
  let open = [goal];
  while (open.length) {
    const next: number[] = [];
    for (const c of open) {
      const [i, j] = [c % NX, Math.floor(c / NX)];
      for (let q = -1; q <= 1; q++) {
        for (let r = -1; r <= 1; r++) {
          const [a, b] = [i + q, j + r];
          if ((!q && !r) || a < 0 || b < 0 || a >= NX || b >= NZ) continue;
          const n = b * NX + a;
          if (solid[n] || (q && r && (solid[j * NX + a] || solid[b * NX + i]))) continue;
          const d = f[c] + (q && r ? 1.414 : 1) * cost[n];
          if (d < f[n] - 1e-3) {
            f[n] = d;
            next.push(n);
          }
        }
      }
    }
    open = next;
  }
  if (fields.size > 60) fields.delete(fields.keys().next().value!);
  fields.set(goal, f);
  return f;
}

/** Richtung zum Ziel um alle Häuser herum; `left` = Weg in Metern. */
export function way(x: number, z: number, gx: number, gz: number): { dx: number; dz: number; left: number } {
  const f = field(gx, gz);
  let c = at(x, z);
  const left = f[c] >= 1e9 ? 99 : f[c] * CELL;
  // Ein paar Zellen vorausschauen, das glättet den Weg.
  for (let k = 0; k < 4; k++) {
    const [i, j] = [c % NX, Math.floor(c / NX)];
    let best = f[c] >= 1e9 ? 2e9 : f[c];
    let to = c;
    for (let q = -1; q <= 1; q++) for (let r = -1; r <= 1; r++) {
      const [a, b] = [i + q, j + r];
      if (a < 0 || b < 0 || a >= NX || b >= NZ) continue;
      const n = b * NX + a;
      if (f[n] < best) [best, to] = [f[n], n];
    }
    if (to === c) break;
    c = to;
  }
  const tx = left < 1.2 ? gx : ((c % NX) + 0.5) * CELL - HALF.x;
  const tz = left < 1.2 ? gz : (Math.floor(c / NX) + 0.5) * CELL - HALF.z;
  const l = Math.hypot(tx - x, tz - z) || 1;
  return { dx: (tx - x) / l, dz: (tz - z) / l, left };
}
