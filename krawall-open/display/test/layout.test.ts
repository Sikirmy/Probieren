import { describe, expect, it } from 'vitest';
import { spareRect, viewLayout } from '../src/render/layout';

describe('Splitscreen-Aufteilung', () => {
  it.each([
    [1, 1, 1],
    [2, 2, 1],
    [3, 2, 2],
    [4, 2, 2],
    [5, 3, 2],
    [6, 3, 2],
    [7, 4, 2],
    [8, 4, 2],
  ])('%i Spieler -> %i Spalten x %i Zeilen', (count, cols, rows) => {
    const rects = viewLayout(count);
    expect(rects).toHaveLength(count);
    for (const r of rects) {
      expect(r.w).toBeCloseTo(1 / cols);
      expect(r.h).toBeCloseTo(1 / rows);
      expect(r.x + r.w).toBeLessThanOrEqual(1 + 1e-9);
      expect(r.y + r.h).toBeLessThanOrEqual(1 + 1e-9);
    }
    // Keine zwei Kacheln am selben Platz
    expect(new Set(rects.map((r) => `${r.x.toFixed(3)}/${r.y.toFixed(3)}`)).size).toBe(count);
  });

  it.each([1, 2, 4, 6, 8])('%i Spieler füllen den Bildschirm ganz', (count) => {
    expect(spareRect(count)).toBeNull();
  });

  it.each([3, 5, 7])('%i Spieler lassen die letzte Kachel für die Rangliste frei', (count) => {
    const rects = viewLayout(count);
    const spare = spareRect(count)!;
    expect(spare).not.toBeNull();
    expect(spare.x + spare.w).toBeCloseTo(1);
    expect(spare.y + spare.h).toBeCloseTo(1);
    expect(rects.some((r) => Math.abs(r.x - spare.x) < 1e-9 && Math.abs(r.y - spare.y) < 1e-9)).toBe(false);
    // Alle Flächen zusammen ergeben genau den Bildschirm.
    const area = rects.reduce((sum, r) => sum + r.w * r.h, 0) + spare.w * spare.h;
    expect(area).toBeCloseTo(1);
  });
});
