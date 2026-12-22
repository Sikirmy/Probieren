// Zeichnungen für den Kritzelkampf: kurze Texte (zwei Zeichen pro Punkt, Punkt zwischen den Strichen) und das,
// was ein Wesen kann. Alles steckt in der Zeichnung: Zacken stechen, Beine laufen, runder Bauch hält aus.

import { clamp } from './math';

export type Pt = [number, number];
/** Kantenlänge des Zeichenfelds; x nach rechts, y nach unten. */
export const SKETCH = 64;
/** So viel Tinte hat man (in Feldern). */
export const INK = 270;
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const MAX_POINTS = 190;

export function packLines(lines: readonly Pt[][]): string {
  const at = (v: number) => ABC[clamp(Math.round(v), 0, SKETCH - 1)];
  return lines.filter((l) => l.length > 1).map((l) => l.map(([x, y]) => at(x) + at(y)).join('')).join('.');
}

export function readLines(text: string): Pt[][] {
  return text.split('.').filter((l) => l.length >= 4).map((l) => [...Array(l.length >> 1)].map((_, i) => [ABC.indexOf(l[i * 2]), ABC.indexOf(l[i * 2 + 1])] as Pt));
}

/** Vom Handy: nur gültige Zeichen und nicht mehr Tinte als erlaubt. */
export function cleanSketch(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > MAX_POINTS * 2 + 60 || !/^[A-Za-z0-9_.-]*$/.test(raw)) return null;
  const lines = raw.split('.');
  if (lines.some((l) => l.length % 2 === 1)) return null;
  return inkOf(readLines(raw)) > INK * 1.15 ? null : lines.filter((l) => l.length >= 4).join('.');
}

export function inkOf(lines: readonly Pt[][]): number {
  let sum = 0;
  for (const l of lines) for (let i = 1; i < l.length; i++) sum += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]);
  return sum;
}

export function boundsOf(lines: readonly Pt[][]): { x0: number; y0: number; x1: number; y1: number } {
  const b = { x0: SKETCH, y0: SKETCH, x1: 0, y1: 0 };
  for (const l of lines) for (const [x, y] of l) {
    b.x0 = Math.min(b.x0, x);
    b.x1 = Math.max(b.x1, x);
    b.y0 = Math.min(b.y0, y);
    b.y1 = Math.max(b.y1, y);
  }
  return b.x1 >= b.x0 ? b : { x0: 0, y0: 0, x1: 1, y1: 1 };
}

/** Fast geschlossene Striche gelten als Fläche. */
export function closed(l: readonly Pt[]): boolean {
  if (l.length < 6) return false;
  const [a, b] = [l[0], l[l.length - 1]];
  return Math.hypot(a[0] - b[0], a[1] - b[1]) < inkOf([l as Pt[]]) * 0.22;
}

export interface Traits {
  /** Stacheln: Schaden. */
  zacken: number;
  /** Bauch: Leben. */
  speck: number;
  /** Beine: Tempo. */
  beine: number;
}

/** Zusammen immer 12 – jede Zeichnung ist gleich stark, nur anders. */
export function traitsOf(lines: readonly Pt[][]): Traits {
  if (lines.length === 0) return { zacken: 4, speck: 4, beine: 4 };
  const b = boundsOf(lines);
  const h = Math.max(4, b.y1 - b.y0);
  let sharp = 0;
  let area = 0;
  for (const l of lines) {
    // Ecken über ein paar Felder hinweg messen, damit zittrige Linien nicht als Zacken zählen.
    const c = thin(l, 3.5);
    for (let i = 1; i < c.length - 1; i++) {
      const u = Math.atan2(c[i][1] - c[i - 1][1], c[i][0] - c[i - 1][0]);
      const v = Math.atan2(c[i + 1][1] - c[i][1], c[i + 1][0] - c[i][0]);
      if (Math.abs(Math.atan2(Math.sin(v - u), Math.cos(v - u))) > 1.35) sharp++;
    }
    if (closed(l)) {
      let s = 0;
      for (let i = 0; i < l.length; i++) {
        const [p, q] = [l[i], l[(i + 1) % l.length]];
        s += p[0] * q[1] - q[0] * p[1];
      }
      area += Math.abs(s) / 2;
    }
  }
  // Beine: So oft schneidet die Zeichnung eine Linie knapp über dem Boden.
  const cut = b.y1 - h * 0.14;
  let legs = 0;
  for (const l of lines) for (let i = 1; i < l.length; i++) if (l[i][1] > cut !== l[i - 1][1] > cut) legs++;
  const raw = [0.8 + sharp * 0.42, 0.8 + area / 330, 0.8 + Math.min(8, legs) * 0.42];
  const sum = raw[0] + raw[1] + raw[2];
  // Mindestens 1,5 von allem, damit niemand völlig wehrlos ist.
  const [zacken, speck, beine] = raw.map((v) => Math.round((1.5 + (v / sum) * 7.5) * 10) / 10);
  return { zacken, speck, beine };
}

/** Punkte im festen Abstand. */
export function thin(l: readonly Pt[], step: number): Pt[] {
  const out: Pt[] = [l[0]];
  for (const p of l) {
    const q = out[out.length - 1];
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) >= step) out.push(p);
  }
  return out;
}

/** Wesen für Bots und für alle, die nichts gemalt haben. */
export function doodle(rnd: () => number): string {
  const arc = (cx: number, cy: number, rx: number, ry: number, n = 20, wob = 0): Pt[] => [...Array(n + 1)].map((_, i) => {
    const w = (i / n) * Math.PI * 2 - Math.PI / 2;
    const k = 1 + (wob && i % 2 && i < n ? wob : 0);
    return [cx + Math.cos(w) * rx * k, cy + Math.sin(w) * ry * k];
  });
  const j = () => (rnd() - 0.5) * 4;
  const list: (() => Pt[][])[] = [
    // Igel: runder Bauch, Rücken voller Zacken
    () => [arc(32, 38, 15, 11, 18), [...Array(11)].map((_, i) => [14 + i * 3.6 + j() * 0.3, i % 2 ? 14 + j() : 27] as Pt), [[24, 48], [23, 56]], [[40, 48], [41, 56]]],
    // Spinne: kleiner Körper, viele lange Beine
    () => [arc(32, 28, 9, 8, 14), ...[-1, 1].flatMap((s) => [0, 1, 2].map((i) => [[32 + s * 8, 28 + i * 2], [32 + s * (15 + i * 2), 20 + i * 5 + j()], [32 + s * (22 - i * 4 + j() * 0.5), 56]] as Pt[]))],
    // Klops: riesiger Bauch, Stummel
    () => [arc(32, 32, 20 + j(), 18, 22), [[25, 49], [24, 55]], [[39, 49], [40, 55]], arc(20, 15, 4, 4, 8), arc(44, 15, 4, 4, 8)],
    // Stern mit Beinen
    () => [arc(32, 29, 10, 10, 14, 0.9), [[27, 40], [25, 56]], [[37, 40], [39, 56]]],
    // Storch: langer Hals, lange Beine
    () => [arc(30, 32, 11, 7, 14), [[39, 28], [44, 12 + j()], [54, 15]], [[27, 38], [26, 58]], [[34, 38], [36, 58]], [[19, 32], [9, 24], [12, 33]]],
    // Drache: Bauch, Zackenkamm, Schwanz
    () => [arc(30, 34, 13, 12, 16), [[42, 28], [50, 18], [58, 21], [49, 26]], [[18, 26], [15, 17], [24, 22], [26, 12], [32, 21]], [[17, 38], [6, 42 + j()], [5, 33]], [[25, 45], [24, 56]], [[36, 45], [37, 56]]],
  ];
  return packLines(list[Math.floor(rnd() * list.length)]());
}
