// Die Rennstrecke: ein Rundkurs über eine kleine Insel. Das Spiel rechnet in Streckenkoordinaten
// (s = Weg entlang der Mitte, läuft über alle Runden weiter; d = Abstand zur Mitte, rechts positiv);
// die Ansicht rechnet sie in die Welt um.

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

export const ROAD = 5.4;
/** Bis zur Bande. */
export const EDGE = 8;
export const LAPS = 3;
const STEP = 2;

/** Stützpunkte [x, Höhe, z], gegen den Uhrzeigersinn um die Insel. */
const POINTS: [number, number, number][] = [
  [-84, 3, -44], [-84, 3, -12], [-84, 3.4, 20], [-80, 5, 50], [-60, 7, 72], [-32, 8.5, 74], [-10, 9.5, 58], [4, 10.5, 36], [26, 11, 24], [48, 10, 36], [62, 8.5, 60], [86, 7.5, 66],
  [106, 7, 48], [108, 7, 22], [94, 6.8, 2], [70, 6.4, -8], [44, 6, -12], [18, 6.4, -12], [-8, 7.2, -6], [-32, 7.4, 2], [-50, 6, -10], [-50, 4.4, -34], [-32, 3, -50], [-10, 2.6, -60], [-8, 2.6, -82], [-28, 2.8, -96], [-56, 3, -94], [-78, 3, -76],
];

function build(): TrackPoint[] {
  const n = POINTS.length;
  const at = (u: number): [number, number, number] => {
    const i = Math.floor(u) % n;
    const t = u - Math.floor(u);
    const p = [-1, 0, 1, 2].map((o) => POINTS[(i + o + n) % n]);
    return [0, 1, 2].map((c) => 0.5 * (2 * p[1][c] + (p[2][c] - p[0][c]) * t + (2 * p[0][c] - 5 * p[1][c] + 4 * p[2][c] - p[3][c]) * t * t + (3 * p[1][c] - p[0][c] - 3 * p[2][c] + p[3][c]) * t ** 3)) as [number, number, number];
  };
  // Fein abtasten, dann in gleich lange Stücke teilen.
  const fine = [...Array(n * 60 + 1)].map((_, i) => at(i / 60));
  const way = [0];
  for (let i = 1; i < fine.length; i++) way.push(way[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][2] - fine[i - 1][2]));
  const total = way[way.length - 1];
  const count = Math.round(total / STEP);
  const out: TrackPoint[] = [];
  let j = 0;
  for (let i = 0; i < count; i++) {
    const s = (i / count) * total;
    while (way[j + 1] < s) j++;
    const t = (s - way[j]) / (way[j + 1] - way[j]);
    const [a, b] = [fine[j], fine[j + 1]];
    out.push({ x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, z: a[2] + (b[2] - a[2]) * t, a: 0, slope: 0, k: 0 });
  }
  const get = (i: number) => out[(i + count) % count];
  // Ecken der Kurve etwas ausbügeln, ein paar sanfte Wellen dazu
  for (let r = 0; r < 6; r++) {
    const m = out.map((_, i) => [(get(i - 1).x + get(i).x * 2 + get(i + 1).x) / 4, (get(i - 1).z + get(i).z * 2 + get(i + 1).z) / 4]);
    out.forEach((p, i) => ([p.x, p.z] = m[i]));
  }
  out.forEach((p, i) => (p.y += Math.sin((i / count) * Math.PI * 2 * 9) * 0.45));
  out.forEach((p, i) => {
    const [o, q] = [get(i - 1), get(i + 1)];
    p.a = Math.atan2(q.x - o.x, q.z - o.z);
    p.slope = (o.y - q.y) / (STEP * 2);
  });
  let last = out[0].a;
  for (const p of out) {
    // Winkel fortlaufend, ohne Sprung bei ±180°
    while (p.a - last > Math.PI) p.a -= Math.PI * 2;
    while (p.a - last < -Math.PI) p.a += Math.PI * 2;
    last = p.a;
  }
  const turn = Math.round((last - out[0].a) / (Math.PI * 2)) * Math.PI * 2;
  out.forEach((p, i) => {
    const o = i === 0 ? out[count - 1].a - turn : out[i - 1].a;
    const q = i === count - 1 ? out[0].a + turn : out[i + 1].a;
    p.k = -(q - o) / (STEP * 2);
  });
  return out;
}

export const TRACK: readonly TrackPoint[] = build();
/** Länge einer Runde. */
export const LAP = TRACK.length * STEP;
export const START = 26;
export const FINISH = START + LAP * LAPS;

/** Weg in der aktuellen Runde. */
export const lapS = (s: number): number => ((s % LAP) + LAP) % LAP;
/** Kürzester Abstand entlang der Runde (für Dinge, die in jeder Runde da sind). */
export function gap(from: number, to: number): number {
  const d = lapS(to - from);
  return d > LAP / 2 ? d - LAP : d;
}

export function trackAt(s: number): TrackPoint {
  const f = lapS(s) / STEP;
  const i = Math.floor(f) % TRACK.length;
  const t = f - Math.floor(f);
  const a = TRACK[i];
  const b = TRACK[(i + 1) % TRACK.length];
  const m = (p: number, q: number) => p + (q - p) * t;
  let da = b.a - a.a;
  while (da > Math.PI) da -= Math.PI * 2;
  while (da < -Math.PI) da += Math.PI * 2;
  return { x: m(a.x, b.x), y: m(a.y, b.y), z: m(a.z, b.z), a: a.a + da * t, slope: m(a.slope, b.slope), k: m(a.k, b.k) };
}

/** Streckenkoordinaten → Welt. Kurven sind leicht überhöht. */
export function onTrack(s: number, d: number): { x: number; y: number; z: number; a: number; bank: number; slope: number } {
  const p = trackAt(s);
  const bank = Math.max(-0.13, Math.min(0.13, p.k * 3.2));
  const over = Math.max(-EDGE, Math.min(EDGE, d));
  return { x: p.x - Math.cos(p.a) * d, y: p.y - over * bank, z: p.z + Math.sin(p.a) * d, a: p.a, bank, slope: p.slope };
}

export type ThingKind = 'heu' | 'matsch' | 'schub' | 'rampe' | 'paket';
export interface Thing {
  k: ThingKind;
  s: number;
  d: number;
}

/** Besondere Stellen als Anteil der Runde: Dorf, Brücke, Tunnel. */
export const PLACES = { dorf: [0.265, 0.36], bruecke: [0.565, 0.655], tunnel: [0.715, 0.775] } as const;
export const inPlace = (k: keyof typeof PLACES, s: number, pad = 0): boolean => lapS(s) > PLACES[k][0] * LAP - pad && lapS(s) < PLACES[k][1] * LAP + pad;

export const THINGS: readonly Thing[] = (() => {
  const out: Thing[] = [];
  const add = (k: ThingKind, u: number, ...ds: number[]) => ds.forEach((d) => out.push({ k, s: Math.round(u * LAP), d }));
  add('paket', 0.1, -3.6, -1.2, 1.2, 3.6);
  add('schub', 0.145, 3.2);
  add('heu', 0.205, -3.4);
  add('rampe', 0.238, 0);
  add('heu', 0.31, 4.3);
  add('schub', 0.345, -3);
  add('paket', 0.385, -3.4, 0, 3.4);
  add('matsch', 0.435, -2.6);
  add('heu', 0.475, 3.6);
  add('schub', 0.54, 2.6);
  add('rampe', 0.612, -2.6, 2.6);
  add('paket', 0.69, -3.6, -1.2, 1.2, 3.6);
  add('schub', 0.745, 0);
  add('matsch', 0.815, 2.8);
  add('heu', 0.86, -3.8);
  add('schub', 0.93, -2.8);
  return out;
})();

/** Schafe, die über die Strecke bummeln. */
export const SHEEP = [{ s: Math.round(0.17 * LAP), off: 0 }, { s: Math.round(0.177 * LAP), off: 2.2 }, { s: Math.round(0.455 * LAP), off: 1 }, { s: Math.round(0.89 * LAP), off: 3 }];
export function sheepD(i: number, t: number): number {
  return Math.sin(t * 0.55 + SHEEP[i].off) * 5;
}
