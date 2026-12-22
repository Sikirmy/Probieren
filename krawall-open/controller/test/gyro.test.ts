import { describe, expect, it } from 'vitest';
import { spec, yawRate } from '../src/gyro';

// rotationRate: alpha um x, beta um y, gamma um z (W3C-Spezifikation, Chromium, WebKit).
const DEG = Math.PI / 180;

describe('Gyro-Zielen', () => {
  it('flach liegend: Drehung um die Bildschirm-Achse (z) ist die Drehung um oben', () => {
    const up = { x: 0, y: 0, z: 9.81 };
    expect(yawRate({ alpha: 0, beta: 0, gamma: 30 }, up)).toBeCloseTo(28 * DEG, 5);
    expect(yawRate({ alpha: 0, beta: 0, gamma: -30 }, up)).toBeCloseTo(-28 * DEG, 5);
  });

  it('im Querformat aufrecht gehalten: es zählt die Achse, die nach oben zeigt', () => {
    // Langseite unten, Bildschirm zum Spieler: die x-Achse des Geräts zeigt nach oben.
    const up = { x: 9.81, y: 0, z: 0 };
    expect(yawRate({ alpha: 40, beta: 0, gamma: 0 }, up)).toBeCloseTo(38 * DEG, 5);
    // Kippen um eine waagrechte Achse dreht das Ziel nicht.
    expect(yawRate({ alpha: 0, beta: 50, gamma: 50 }, up)).toBe(0);
  });

  it('schräg gehalten: Anteil nach der Neigung', () => {
    const s = Math.SQRT1_2 * 9.81;
    expect(yawRate({ alpha: 0, beta: 20, gamma: 20 }, { x: 0, y: s, z: s })).toBeCloseTo((20 * Math.SQRT2 - 2) * DEG, 5);
  });

  it('Zittern und fehlende Daten bewegen nichts', () => {
    expect(yawRate({ alpha: 0, beta: 0, gamma: 1.5 }, { x: 0, y: 0, z: 9.81 })).toBe(0);
    expect(yawRate({ alpha: 0, beta: 0, gamma: 90 }, { x: 0, y: 0, z: 0.5 })).toBe(0);
    expect(yawRate({ alpha: null, beta: null, gamma: null }, { x: null, y: null, z: null })).toBe(0);
  });

  it('iPhone: umgekehrtes Vorzeichen der Beschleunigung wird ausgeglichen', () => {
    expect(spec({ x: 0, y: 0, z: -9.8 }, true)).toEqual({ x: -0, y: -0, z: 9.8 });
    expect(spec({ x: 1, y: 2, z: 9.8 }, false)).toEqual({ x: 1, y: 2, z: 9.8 });
    expect(spec({ x: null, y: null, z: null })).toBeNull();
  });
});
