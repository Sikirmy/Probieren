import { describe, expect, it } from 'vitest';
import { PAD, PadState, stick } from '../src/input/GamepadInput';

const buttons = (...down: number[]) => Array.from({ length: 17 }, (_, i) => (down.includes(i) ? 1 : 0));
const snap = (down: number[] = [], axes = [0, 0, 0, 0]) => ({ connected: true, axes, buttons: buttons(...down) });

describe('Gamepad', () => {
  it('Totzone: kleines Zittern bewegt nichts, voller Ausschlag bleibt 1', () => {
    expect(stick(0.1, 0.1)).toEqual({ x: 0, y: 0 });
    expect(stick(1, 0).x).toBeCloseTo(1);
    expect(Math.hypot(stick(0.6, 0.6).x, stick(0.6, 0.6).y)).toBeLessThanOrEqual(1);
  });

  it('linker Stick läuft (oben = vorwärts), rechter Stick dreht (rechts = Drehung nach rechts)', () => {
    const pad = new PadState(5, 2);
    pad.update(snap([], [0, -1, 1, 0]));
    const intent = pad.sample(0.1, false);
    expect(intent.moveY).toBeCloseTo(1);
    expect(intent.aimDelta).toBeLessThan(0);
    // In Schlagweite dreht es feiner.
    expect(Math.abs(pad.sample(0.1, true).aimDelta)).toBeLessThan(Math.abs(intent.aimDelta));
  });

  it('Flanken kommen genau einmal an, gehaltene Tasten solange sie gedrückt sind', () => {
    const pad = new PadState(5, 2);
    pad.update(snap([PAD.a, PAD.rt]));
    let intent = pad.sample(1 / 60, false);
    expect(intent.jump).toBe(true);
    expect(intent.shotHeld).toBe(true);
    pad.update(snap([PAD.a, PAD.rt]));
    intent = pad.sample(1 / 60, false);
    expect(intent.jump).toBe(false);
    expect(intent.shotHeld).toBe(true);
  });

  it('RB: halten zielt, loslassen setzt ein; Steuerkreuz wählt den Winkel', () => {
    const pad = new PadState(5, 2);
    pad.update(snap([PAD.rb, PAD.up]));
    let intent = pad.sample(1 / 60, false);
    expect(intent.aimItem).toBe(true);
    expect(intent.useItem).toBe(false);
    expect(intent.angleIndex).toBe(3);
    pad.update(snap([]));
    intent = pad.sample(1 / 60, false);
    expect(intent.useItem).toBe(true);
  });

  it('RB gehalten: rechter Stick hoch neigt, B bricht ab (kein Einsatz, kein Hechtsprung)', () => {
    const pad = new PadState(5, 2);
    pad.update(snap([PAD.rb], [0, 0, 0, -1]));
    let intent = pad.sample(1 / 60, false);
    expect(intent.aimItem).toBe(true);
    expect(intent.aimPitch).toBeGreaterThan(0);
    pad.update(snap([PAD.rb, PAD.b]));
    intent = pad.sample(1 / 60, false);
    expect(intent.aimItem).toBe(false);
    expect(intent.dive).toBe(false);
    pad.update(snap([]));
    expect(pad.sample(1 / 60, false).useItem).toBe(false);
  });

  it('meldet Start und Steuerkreuz als Befehle', () => {
    const pad = new PadState(5, 2);
    expect(pad.update(snap([PAD.start, PAD.left]))).toEqual(['start', 'left']);
    expect(pad.update(snap([PAD.start, PAD.left]))).toEqual([]);
  });
});
