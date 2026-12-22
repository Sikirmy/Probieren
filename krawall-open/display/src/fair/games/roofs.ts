// Die Dächer des Dach-Rennens. Es geht immer nach -z. Aus derselben Zahl entsteht überall dieselbe Strecke –
// die Ansicht baut sie also selbst nach, ohne dass sie verschickt werden muss.

import { mulberry32 } from '@krawall/shared';

export type RoofKind = 'flach' | 'giebel' | 'rutsche' | 'brett' | 'markise' | 'kran';

export interface Roof {
  n: number;
  /** Abschnitt: Dächer mit derselben Nummer liegen nebeneinander. */
  g: number;
  k: RoofKind;
  x: number;
  z: number;
  /** Halbe Breite und halbe Länge. */
  w: number;
  l: number;
  y: number;
  /** Rutsche: so viel tiefer ist das Ende. Kran: Schwingweite, Tempo, Versatz. */
  drop: number;
  amp: number;
  speed: number;
  ph: number;
}

export type Trap =
  | { k: 'kamin'; x: number; y: number; z: number; r: number }
  | { k: 'hahn'; x: number; y: number; z: number; r: number; speed: number; ph: number }
  | { k: 'wurst'; x: number; y: number; z: number; r: number; speed: number; ph: number };

export interface Course {
  roofs: Roof[];
  traps: Trap[];
  chili: { x: number; y: number; z: number }[];
  /** Zahl der Abschnitte und z der Ziellinie. */
  groups: number;
  finish: number;
}

const cache = new Map<number, Course>();

export function course(seed: number): Course {
  const old = cache.get(seed);
  if (old) return old;
  const rnd = mulberry32(seed ^ 0x5d2c);
  const range = (a: number, b: number) => a + rnd() * (b - a);
  const roofs: Roof[] = [];
  const traps: Trap[] = [];
  const chili: Course['chili'] = [];
  const add = (r: Partial<Roof> & Pick<Roof, 'g' | 'k' | 'x' | 'z' | 'w' | 'l' | 'y'>): Roof => {
    const o = { drop: 0, amp: 0, speed: 0, ph: 0, ...r, n: roofs.length };
    roofs.push(o);
    return o;
  };
  // Startdach: breit genug für acht
  add({ g: 0, k: 'flach', x: 0, z: 0, w: 5.4, l: 5, y: 0 });
  let z = -5;
  let x = 0;
  let y = 0;
  let g = 0;
  const kinds = ['kamin', 'giebel', 'hahn', 'gabel', 'rutsche', 'wurst', 'markise', 'kran', 'treppe'] as const;
  let last = '';
  let bag: (typeof kinds)[number][] = [];
  const PARTS = 26;
  for (let i = 0; i < PARTS; i++) {
    if (bag.length === 0) bag = [...kinds].sort(() => rnd() - 0.5);
    // Zum Warmwerden zwei leichte Dächer
    const k = i === 0 ? 'kamin' : i === 1 ? 'giebel' : bag.pop()!;
    const gap = Math.min(3.9, 2.2 + i * 0.07 + rnd() * 0.7);
    // Nach einer Gabel liegt das nächste Dach in der Mitte, damit beide Wege passen.
    const side = last === 'gabel' ? 0.6 : 2.2;
    x = Math.max(-9, Math.min(9, x + range(-side, side)));
    last = k;
    y = Math.max(-2.5, Math.min(5, y + range(-0.7, 0.7)));
    z -= gap;
    g++;
    const flat = (l: number, w = range(2.7, 3.5)) => {
      const r = add({ g, k: 'flach', x, z: z - l, w, l, y });
      z -= l * 2;
      return r;
    };
    if (k === 'kamin') {
      const r = flat(range(5, 6.5));
      for (const s of [-0.5, 0.45]) traps.push({ k: 'kamin', x: r.x + (rnd() < 0.5 ? -1 : 1) * range(0.6, r.w - 1), y: r.y, z: r.z + s * r.l, r: 0.62 });
    } else if (k === 'giebel') {
      const l = range(4.5, 6);
      add({ g, k: 'giebel', x, z: z - l, w: 2.7, l, y });
      if (rnd() < 0.6) chili.push({ x, y: y + 1.9, z: z - l });
      z -= l * 2;
    } else if (k === 'hahn') {
      const r = flat(4.6, 3.6);
      traps.push({ k: 'hahn', x: r.x, y: r.y, z: r.z, r: 3.1, speed: (rnd() < 0.5 ? -1 : 1) * range(1.5, 2.1), ph: rnd() * 6 });
    } else if (k === 'gabel') {
      // Links schmal und schnell mit Chili, rechts breit mit Kamin – oder umgekehrt
      const s = rnd() < 0.5 ? -1 : 1;
      const l = 6;
      add({ g, k: 'brett', x: x + s * 2.5, z: z - l, w: 0.85, l, y: y + 0.2 });
      chili.push({ x: x + s * 2.5, y: y + 0.9, z: z - l - 2 });
      const r = add({ g, k: 'flach', x: x - s * 2.2, z: z - l, w: 2, l, y });
      traps.push({ k: 'kamin', x: r.x, y, z: r.z, r: 0.75 });
      z -= l * 2;
    } else if (k === 'rutsche') {
      const l = 6.5;
      add({ g, k: 'rutsche', x, z: z - l, w: 2.6, l, y: y + 1, drop: 3.4 });
      z -= l * 2;
      y -= 2.4;
      if (rnd() < 0.5) chili.push({ x: x + range(-1.5, 1.5), y: y + 2.6, z: z + l });
    } else if (k === 'wurst') {
      const r = flat(6, 2.8);
      for (const [i2, s] of [-0.45, 0.45].entries()) traps.push({ k: 'wurst', x: r.x, y: r.y, z: r.z + s * r.l, r: 3, speed: range(1.7, 2.2), ph: i2 * 1.6 + rnd() });
    } else if (k === 'markise') {
      add({ g, k: 'markise', x, z: z - 2.7, w: 2.6, l: 2.7, y: y - 0.4 });
      z -= 5.4 + 2.2;
      y += 3;
      g++;
      flat(4);
    } else if (k === 'kran') {
      add({ g, k: 'kran', x, z: z - 2.2, w: 1.9, l: 2.2, y, amp: 2.6, speed: range(0.9, 1.25), ph: rnd() * 6 });
      z -= 4.4 + 2.6;
      g++;
      flat(3.6);
    } else {
      // Drei kurze Stufen hinauf
      for (let j = 0; j < 3; j++) {
        if (j > 0) {
          z -= 2.2;
          y += 0.95;
          x += range(-1.6, 1.6);
          g++;
        }
        add({ g, k: 'flach', x, z: z - 1.7, w: 1.9, l: 1.7, y });
        z -= 3.4;
      }
    }
  }
  g++;
  z -= 2.8;
  const end = add({ g, k: 'flach', x, z: z - 9, w: 5.6, l: 9, y: Math.max(-2.5, y - 0.4) });
  const out: Course = { roofs, traps, chili, groups: g, finish: end.z + 4 };
  if (cache.size > 6) cache.clear();
  cache.set(seed, out);
  return out;
}

/** Mitte eines Dachs zur Zeit t (Krandächer schwingen). */
export const roofX = (r: Roof, t: number): number => (r.amp ? r.x + Math.sin(t * r.speed + r.ph) * r.amp : r.x);

/** Höhe des Dachs an einer Stelle. */
export function roofY(r: Roof, x: number, z: number, t: number): number {
  if (r.k === 'giebel') return r.y + (r.w - Math.min(r.w, Math.abs(x - r.x))) * 0.5;
  if (r.k === 'rutsche') return r.y - r.drop * Math.min(1, Math.max(0, (r.z + r.l - z) / (r.l * 2)));
  void t;
  return r.y;
}

export const onRoof = (r: Roof, x: number, z: number, t: number, slack = 0): boolean => Math.abs(z - r.z) <= r.l + slack && Math.abs(x - roofX(r, t)) <= r.w + slack;

/** Winkel des Wetterhahns bzw. Ausschlag der Wurst. */
export const swing = (q: Trap, t: number): number => (q.k === 'hahn' ? q.ph + q.speed * t : q.k === 'wurst' ? Math.sin(q.ph + q.speed * t) * 1.05 : 0);
/** Die Wurst hängt an einem Seil von oben. */
export const ROPE = 4.6;
