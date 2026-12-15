import { describe, expect, it } from 'vitest';
import { yawRate } from '../src/gyro';

const DEG = Math.PI / 180;

describe('Gyro-Zielen', () => {
  it('flach liegend: Drehung um die Bildschirm-Achse (alpha) ist die Drehung um oben', () => {
    const up = { x: 0, y: 0, z: 9.81 };
    expect(yawRate({ alpha: 30, beta: 0, gamma: 0 }, up)).toBeCloseTo(28 * DEG, 5);
    expect(yawRate({ alpha: -30, beta: 0, gamma: 0 }, up)).toBeCloseTo(-28 * DEG, 5);
  });

  it('im Querformat aufrecht gehalten: es zählt die Achse, die nach oben zeigt', () => {
    // Langseite unten, Bildschirm zum Spieler: die x-Achse des Geräts zeigt nach oben.
    const up = { x: 9.81, y: 0, z: 0 };
    expect(yawRate({ alpha: 0, beta: 40, gamma: 0 }, up)).toBeCloseTo(38 * DEG, 5);
    // Kippen um eine waagrechte Achse dreht das Ziel nicht.
    expect(yawRate({ alpha: 50, beta: 0, gamma: 50 }, up)).toBe(0);
  });

  it('schräg gehalten: Anteil nach der Neigung', () => {
    const s = Math.SQRT1_2 * 9.81;
    expect(yawRate({ alpha: 20, beta: 0, gamma: 20 }, { x: 0, y: s, z: s })).toBeCloseTo((20 * Math.SQRT2 - 2) * DEG, 5);
  });

  it('Zittern und fehlende Daten bewegen nichts', () => {
    expect(yawRate({ alpha: 1.5, beta: 0, gamma: 0 }, { x: 0, y: 0, z: 9.81 })).toBe(0);
    expect(yawRate({ alpha: 90, beta: 0, gamma: 0 }, { x: 0, y: 0, z: 0.5 })).toBe(0);
    expect(yawRate({ alpha: null, beta: null, gamma: null }, { x: null, y: null, z: null })).toBe(0);
  });
});
