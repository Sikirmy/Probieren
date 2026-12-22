import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {} });
const { JerkDetector, ShakeDetector, SwingDetector, steerOf, toScreen } = await import('../src/fair/motion');

const G = 9.81;
const still = { dt: 1 / 60, up: { x: 0, y: G, z: 0 }, acc: { x: 0, y: 0, z: 0 }, rot: { x: 0, y: 0, z: 0 } };

describe('Bewegungssteuerung', () => {
  it('Bildschirm-Achsen: im Querformat (90°) zeigt die Geräte-Achse x nach oben', () => {
    expect(toScreen({ x: 1, y: 0, z: 0 }, 90)).toEqual({ x: 0, y: 1, z: 0 });
    expect(toScreen({ x: 1, y: 0, z: 0 }, 270)).toMatchObject({ y: -1 });
    expect(toScreen({ x: 0.3, y: 0.4, z: 0.5 }, 0)).toMatchObject({ x: 0.3, y: 0.4, z: 0.5 });
  });

  it('Lenkrad: im Uhrzeigersinn ist rechts, gerade ist null, egal wie weit das Handy nach hinten kippt', () => {
    expect(steerOf({ x: 0, y: G, z: 0 })).toBeCloseTo(0);
    // Handy im Uhrzeigersinn gedreht: "oben" wandert auf dem Bildschirm nach links.
    expect(steerOf({ x: -G * Math.sin(0.4), y: G * Math.cos(0.4), z: 0 })).toBeGreaterThan(0.5);
    expect(steerOf({ x: G * Math.sin(0.4), y: 0, z: G * Math.cos(0.4) })).toBeLessThan(-0.5);
    expect(steerOf({ x: -G, y: 0, z: 0 })).toBe(1);
  });

  it('Schwung: meldet sich einmal, mit Richtung; Zittern nicht', () => {
    const d = new SwingDetector();
    for (let i = 0; i < 30; i++) expect(d.feed({ ...still, rot: { x: 20, y: 30, z: 5 } })).toBeNull();
    const hits = [];
    // Drehung um oben, von oben gesehen im Uhrzeigersinn = nach rechts.
    for (let i = 0; i < 12; i++) hits.push(d.feed({ ...still, acc: { x: 20, y: 0, z: 0 }, rot: { x: 0, y: -600, z: 0 } }));
    const swings = hits.filter((h) => h !== null);
    expect(swings).toHaveLength(1);
    expect(swings[0]!.x).toBeGreaterThan(0.5);
    expect(swings[0]!.v).toBeGreaterThan(0.35);
  });

  it('Schwung: Nach dem Ausholen wird der stärkere Schwung in die andere Richtung auch gemeldet', () => {
    const d = new SwingDetector();
    const hits = [];
    const turn = (y: number, n: number) => {
      for (let i = 0; i < n; i++) hits.push(d.feed({ ...still, rot: { x: 0, y: y * Math.sin(((i + 0.5) / n) * Math.PI), z: 0 } }));
    };
    turn(420, 14);
    turn(-900, 16);
    turn(350, 14);
    const swings = hits.filter((h) => h !== null);
    expect(swings).toHaveLength(2);
    expect(swings[0]!.x).toBeLessThan(0);
    expect(swings[1]!.x).toBeGreaterThan(0.5);
  });

  it('Stoss: einmal pro Bewegung', () => {
    const d = new JerkDetector(12, 1e9, 0.7);
    let n = 0;
    for (let i = 0; i < 20; i++) if (d.feed({ ...still, acc: { x: 0, y: 0, z: -16 } })) n++;
    expect(n).toBe(1);
  });

  it('Schütteln braucht mehrere Richtungswechsel, ein Schwung reicht nicht', () => {
    const d = new ShakeDetector();
    for (let i = 0; i < 20; i++) expect(d.feed({ ...still, acc: { x: 18, y: 0, z: 0 } })).toBe(false);
    let n = 0;
    for (let i = 0; i < 40; i++) if (d.feed({ ...still, acc: { x: Math.sin(i * 0.7) * 20, y: 0, z: 0 } })) n++;
    expect(n).toBeGreaterThanOrEqual(1);
  });
});
