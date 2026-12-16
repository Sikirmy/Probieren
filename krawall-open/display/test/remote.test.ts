import { describe, expect, it } from 'vitest';
import { HELD } from '@krawall/shared';
import type { ControllerToDisplay } from '@krawall/shared';
import { RemoteInput } from '../src/net/RemoteInput';

function setup() {
  let now = 0;
  let seq = 0;
  const input = new RemoteInput(5, 2, () => now);
  const state = (mx: number, my: number, ay: number, h = 0, s = seq++): ControllerToDisplay => ({ t: 'in', s, mx, my, ay, h });
  return { input, state, advance: (ms: number) => (now += ms) };
}

describe('Eingabe vom Handy', () => {
  it('übernimmt den Joystick-Zustand und begrenzt ihn auf -1..1', () => {
    const { input, state } = setup();
    input.handle(state(0.5, -0.25, 0));
    expect(input.sample()).toMatchObject({ moveX: 0.5, moveY: -0.25 });
    input.handle(state(7, -9, 0));
    expect(input.sample()).toMatchObject({ moveX: 1, moveY: -1 });
  });

  it('macht aus dem aufsummierten Zielwinkel eine Drehung und verteilt sie über wenige Schritte', () => {
    const { input, state } = setup();
    input.handle(state(0, 0, 10)); // erster Wert misst nur ein
    expect(input.sample().aimDelta).toBe(0);
    input.handle(state(0, 0, 10.3));
    const first = input.sample().aimDelta;
    expect(first).toBeGreaterThan(0.1);
    expect(first).toBeLessThan(0.3);
    let total = first;
    for (let i = 0; i < 30; i++) total += input.sample().aimDelta;
    expect(total).toBeCloseTo(0.3, 6);
  });

  it('verwirft überholte Eingaben (zwei Wege: WebRTC und Server), nimmt aber einen Neustart des Handys an', () => {
    const { input, state } = setup();
    input.handle(state(1, 0, 0, 0, 100));
    input.handle(state(0, 1, 0, 0, 98)); // älter, kam auf dem langsameren Weg
    expect(input.sample()).toMatchObject({ moveX: 1, moveY: 0 });
    input.handle(state(0, 1, 0, 0, 100)); // doppelt
    expect(input.sample()).toMatchObject({ moveX: 1, moveY: 0 });
    input.handle(state(0, 0.5, 0, 0, 0)); // Handy neu geladen: zählt von vorn
    expect(input.sample()).toMatchObject({ moveX: 0, moveY: 0.5 });
  });

  it('liefert Sprung und Hechtsprung genau einmal', () => {
    const { input, state } = setup();
    input.handle(state(0, 0, 0));
    input.handle({ t: 'btn', b: 'jump', d: 1 });
    input.handle({ t: 'btn', b: 'dive', d: 1 });
    expect(input.sample()).toMatchObject({ jump: true, dive: true });
    expect(input.sample()).toMatchObject({ jump: false, dive: false });
    input.handle({ t: 'btn', b: 'jump', d: 0 }); // Loslassen löst nichts aus
    expect(input.sample().jump).toBe(false);
  });

  it('hält den Schlag-Button per Ereignis sofort und gleicht ihn mit dem Zustand ab', () => {
    const { input, state } = setup();
    input.handle(state(0, 0, 0));
    input.handle({ t: 'btn', b: 'shot', d: 1 });
    expect(input.sample().shotHeld).toBe(true);
    // Das Loslassen-Ereignis ging verloren: Der nächste Zustand ohne Bit korrigiert es.
    input.handle(state(0, 0, 0, 0));
    expect(input.sample().shotHeld).toBe(false);
    input.handle(state(0, 0, 0, HELD.shot | HELD.gas));
    expect(input.sample()).toMatchObject({ shotHeld: true, gas: true });
  });

  it('verliert einen sehr kurzen Tipp auf den Schlag-Button nicht', () => {
    const { input, state } = setup();
    input.handle(state(0, 0, 0));
    // Drücken und Loslassen treffen zwischen zwei Simulationsschritten ein.
    input.handle({ t: 'btn', b: 'shot', d: 1 });
    input.handle({ t: 'btn', b: 'shot', d: 0 });
    expect(input.sample().shotHeld).toBe(true);
    expect(input.sample().shotHeld).toBe(false);
  });

  it('wählt die Winkelstufe und ignoriert ungültige Werte', () => {
    const { input } = setup();
    input.handle({ t: 'angle', i: 4 });
    expect(input.sample().angleIndex).toBe(4);
    input.handle({ t: 'angle', i: 99 });
    expect(input.sample().angleIndex).toBe(4);
    input.handle({ t: 'angle', i: Number.NaN });
    expect(input.sample().angleIndex).toBe(4);
  });

  it('verwirft kaputte Zustände', () => {
    const { input, state } = setup();
    input.handle(state(0.4, 0.4, 0));
    input.handle({ t: 'in', s: 1, mx: 'links', my: null, ay: {}, h: 0 } as unknown as ControllerToDisplay);
    input.handle(state(Number.POSITIVE_INFINITY, 0, 0));
    expect(input.sample()).toMatchObject({ moveX: 0.4, moveY: 0.4 });
  });

  it('lässt den Golfer stehen, wenn länger kein Zustand mehr kommt', () => {
    const { input, state, advance } = setup();
    input.handle(state(0, 1, 0, HELD.shot));
    advance(200);
    expect(input.sample()).toMatchObject({ moveY: 1, shotHeld: true });
    advance(300); // 500 ms ohne Nachricht
    expect(input.sample()).toMatchObject({ moveX: 0, moveY: 0, shotHeld: false });
  });

  it('springt nach einem Reconnect nicht in der Zielrichtung', () => {
    const { input, state } = setup();
    input.handle(state(0, 0, 1));
    input.reset();
    input.handle(state(0, 0, 250)); // neu geladenes Handy zählt wieder von vorn bzw. anders
    expect(input.sample().aimDelta).toBe(0);
    expect(input.sample()).toMatchObject({ moveX: 0, moveY: 0, shotHeld: false });
  });

  it('Item-Karte: Halten zielt, Loslassen setzt ein, nach oben gezogen wirft weg', () => {
    const { input, state } = setup();
    input.handle(state(0, 0, 0));
    input.handle({ t: 'item', a: 'aim', slot: 2 });
    expect(input.sample()).toMatchObject({ aimItem: true, itemSlot: 2, useItem: false });
    // Das Zielen hält an, bis die Karte losgelassen wird.
    expect(input.sample()).toMatchObject({ aimItem: true, itemSlot: -1 });
    input.handle({ t: 'item', a: 'use', slot: 2 });
    expect(input.sample()).toMatchObject({ aimItem: false, itemSlot: 2, useItem: true });
    expect(input.sample()).toMatchObject({ aimItem: false, useItem: false });

    input.handle({ t: 'item', a: 'aim', slot: 1 });
    input.handle({ t: 'item', a: 'drop', slot: 1 });
    expect(input.sample()).toMatchObject({ aimItem: false, itemSlot: 1, dropItem: true, useItem: false });

    input.handle({ t: 'item', a: 'aim', slot: 0 });
    input.handle({ t: 'item', a: 'cancel', slot: 0 });
    expect(input.sample()).toMatchObject({ aimItem: false, useItem: false, dropItem: false });

    input.handle({ t: 'item', a: 'use', slot: 7 }); // gibt es nicht
    expect(input.sample().useItem).toBe(false);
  });

  it('Item-Karte hoch/runter ziehen: Neigung kommt nur beim Zielen an', () => {
    const { input } = setup();
    let seq = 100;
    const lift = (ap: number) => input.handle({ t: 'in', s: seq++, mx: 0, my: 0, ay: 0, ap, h: 0 });
    lift(0);
    input.handle({ t: 'item', a: 'aim', slot: 0 });
    lift(0.3);
    let total = 0;
    for (let i = 0; i < 20; i++) total += input.sample().aimPitch;
    expect(total).toBeCloseTo(0.3, 3);
    input.handle({ t: 'item', a: 'cancel', slot: 0 });
    lift(0.6);
    expect(input.sample().aimPitch).toBe(0);
  });
});
