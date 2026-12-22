// Die Rennstrecke: ein geschwungenes Band den Berg hinunter. Das Spiel rechnet in Streckenkoordinaten
// (s = Weg entlang der Mitte, d = Abstand zur Mitte, rechts positiv); die Ansicht rechnet sie in die Welt um.

export interface TrackPoint {
  x: number;
  y: number;
  z: number;
  /** Fahrtrichtung (Drehung um y) und Gefälle. */
  a: number;
  slope: number;
  /** Krümmung in 1/m, positiv = Rechtskurve. */
  k: number;
}

export const ROAD = 4.6;
/** Bis zum Zaun. */
export const EDGE = 6.6;
const STEP = 2;

/** Kurven als Bausteine: [Länge, Drehung in Grad (rechts positiv), Gefälle in m pro 100 m]. */
const PIECES: [number, number, number][] = [
  [70, 0, 5], [60, 55, 8], [40, 0, 9], [70, -95, 8], [50, 0, 12], [75, 110, 7], [45, -40, 10], [60, 0, 14],
  [70, -100, 7], [35, 0, 6], [60, 85, 8], [40, -60, 9], [40, 60, 9], [80, 0, 13], [80, -120, 6], [45, 0, 10], [70, 95, 7], [50, 0, 8], [55, 40, 8], [90, 0, 5],
];

function build(): TrackPoint[] {
  const out: TrackPoint[] = [];
  let x = 0;
  let y = 0;
  let z = 0;
  let a = 0;
  for (const [len, turn, drop] of PIECES) {
    const n = Math.round(len / STEP);
    for (let i = 0; i < n; i++) {
      // Weich ein- und ausleiten.
      const u = (i + 0.5) / n;
      const ease = Math.min(1, Math.min(u, 1 - u) * 5) / 0.8;
      const k = ((turn * Math.PI) / 180 / len) * ease;
      out.push({ x, y, z, a, slope: 0, k });
      a -= k * STEP;
      x += Math.sin(a) * STEP;
      z += Math.cos(a) * STEP;
      y -= (drop / 100) * STEP;
    }
  }
  // Gefälle und kleine Wellen glätten.
  const raw = out.map((p, i) => p.y + Math.sin(i * 0.11) * 0.5);
  out.forEach((p, i) => {
    let sum = 0;
    let c = 0;
    for (let j = Math.max(0, i - 8); j <= Math.min(out.length - 1, i + 8); j++) {
      sum += raw[j];
      c++;
    }
    p.y = sum / c;
  });
  out.forEach((p, i) => {
    const q = out[Math.min(out.length - 1, i + 1)];
    const o = out[Math.max(0, i - 1)];
    p.slope = (o.y - q.y) / (STEP * 2);
  });
  return out;
}

export const TRACK: readonly TrackPoint[] = build();
export const TRACK_LEN = (TRACK.length - 1) * STEP;
export const START = 14;
export const FINISH = TRACK_LEN - 34;

export function trackAt(s: number): TrackPoint {
  const f = Math.max(0, Math.min(TRACK.length - 1.001, s / STEP));
  const i = Math.floor(f);
  const t = f - i;
  const a = TRACK[i];
  const b = TRACK[i + 1];
  const m = (p: number, q: number) => p + (q - p) * t;
  return { x: m(a.x, b.x), y: m(a.y, b.y), z: m(a.z, b.z), a: m(a.a, b.a), slope: m(a.slope, b.slope), k: m(a.k, b.k) };
}

/** Streckenkoordinaten → Welt. Kurven sind leicht überhöht. */
export function onTrack(s: number, d: number): { x: number; y: number; z: number; a: number; bank: number; slope: number } {
  const p = trackAt(s);
  const bank = Math.max(-0.14, Math.min(0.14, p.k * 4));
  const over = Math.max(-ROAD, Math.min(ROAD, d));
  return { x: p.x - Math.cos(p.a) * d, y: p.y - over * bank, z: p.z + Math.sin(p.a) * d, a: p.a, bank, slope: p.slope };
}

export type ThingKind = 'heu' | 'matsch' | 'schub' | 'rampe' | 'paket';
export interface Thing {
  k: ThingKind;
  s: number;
  d: number;
}

export const THINGS: readonly Thing[] = (() => {
  const out: Thing[] = [];
  const add = (k: ThingKind, s: number, ...ds: number[]) => ds.forEach((d) => out.push({ k, s, d }));
  add('paket', 95, -3, -1, 1, 3);
  add('heu', 140, -1.5);
  add('schub', 185, 2.6);
  add('heu', 215, 3.2, 1.7);
  add('matsch', 262, -2.4);
  add('rampe', 290, 0);
  add('paket', 335, -3, 0, 3);
  add('heu', 385, -3.4, -1.9);
  add('schub', 402, 3);
  add('matsch', 455, 0);
  add('heu', 485, 3.4, -3.4);
  add('paket', 520, -2.6, 0, 2.6);
  add('schub', 560, -3);
  add('heu', 600, 0);
  add('matsch', 640, 2.6);
  add('rampe', 700, -2, 2);
  add('paket', 745, -3, -1, 1, 3);
  add('heu', 790, 2.4);
  add('schub', 822, -2.8);
  add('matsch', 862, -1.6, 2.6);
  add('heu', 905, -3, 3);
  add('paket', 935, -2.6, 0, 2.6);
  add('rampe', 985, 0);
  add('schub', 1030, 2.4);
  add('heu', 1050, -1);
  return out.filter((t) => t.s < FINISH - 20);
})();

/** Schafe, die über die Strecke bummeln. */
export const SHEEP = [{ s: 425, off: 0 }, { s: 432, off: 2.2 }, { s: 665, off: 1 }, { s: 880, off: 3 }, { s: 888, off: 0.5 }];
export function sheepD(i: number, t: number): number {
  return Math.sin(t * 0.55 + SHEEP[i].off) * 4.4;
}
