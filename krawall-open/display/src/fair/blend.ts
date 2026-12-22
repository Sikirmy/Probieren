// Weiches Überblenden zwischen zwei Zuständen für Bildschirme, die nur 20-mal pro Sekunde einen Stand bekommen.

import { angleDiff } from '@krawall/shared';

/** Diese Zahlen sind stetige Grössen; alles andere (Punkte, Leben …) springt. */
const SMOOTH = new Set(['x', 'y', 'z', 's', 'd', 'h', 'ox', 'oz', 'pit', 'duck', 'act', 'ch', 'tip', 'fat', 'st', 'v', 't', 'pt', 'r', 'left', 'heat']);
/** Grössere Sprünge sind Versetzen (Neustart, Rückkehr), kein Laufen. */
const JUMP = 4;

export function blend(a: unknown, b: unknown, t: number, key = ''): unknown {
  if (typeof b === 'number') {
    if (typeof a !== 'number' || a === b) return b;
    if (key === 'a') return a + angleDiff(a, b) * t;
    return SMOOTH.has(key) && Math.abs(b - a) < JUMP ? a + (b - a) * t : b;
  }
  if (Array.isArray(b)) {
    if (!Array.isArray(a)) return b;
    return b.map((q, i) => {
      const id = q && typeof q === 'object' ? ((q as { id?: unknown }).id ?? (q as { n?: unknown }).n) : undefined;
      // Spieler und Geschosse gehören über ihre Kennung zusammen, nicht über den Platz in der Liste.
      const old = id === undefined ? a[i] : typeof id === 'string' ? a.find((o) => o?.id === id) : a.find((o) => o?.n === id);
      return blend(old, q, t);
    });
  }
  if (b && typeof b === 'object') {
    if (!a || typeof a !== 'object') return b;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(b)) out[k] = blend((a as Record<string, unknown>)[k], v, t, k);
    return out;
  }
  return b;
}
