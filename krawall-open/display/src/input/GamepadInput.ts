// Gamepads am Display: Jeder Controller (Standard-Belegung, z. B. Xbox oder PlayStation) kann als eigener
// Spieler beitreten. Wird einmal pro Bild abgefragt; Flanken (Sprung, Schwung …) werden wie bei der Tastatur
// gesammelt und vom nächsten Simulationsschritt verbraucht.

import { clamp } from '@krawall/shared';
import type { PlayerIntent } from '../sim/types';

/** Tasten der Standard-Belegung (https://w3c.github.io/gamepad/#remapping). */
export const PAD = {
  a: 0,
  b: 1,
  x: 2,
  y: 3,
  lb: 4,
  rb: 5,
  lt: 6,
  rt: 7,
  back: 8,
  start: 9,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
} as const;

/** Tasten, die das Spiel zusätzlich zum Golfer meldet (Beitreten, Lobby, Weiter). */
export type PadCommand = 'start' | 'back' | 'a' | 'up' | 'down' | 'left' | 'right';

const DEAD_ZONE = 0.2;
const TRIGGER = 0.4;
/** Drehgeschwindigkeit mit dem rechten Stick (rad/s): normal und fein in Schlagweite. */
const TURN_RATE = 2.6;
const TURN_RATE_FINE = 0.8;

/** Stick mit runder Totzone; danach wieder von 0 bis 1. */
export function stick(x: number, y: number): { x: number; y: number } {
  const length = Math.hypot(x, y);
  if (length < DEAD_ZONE) return { x: 0, y: 0 };
  const scaled = Math.min(1, (length - DEAD_ZONE) / (1 - DEAD_ZONE));
  return { x: (x / length) * scaled, y: (y / length) * scaled };
}

/** Was von einem Gamepad zuletzt gelesen wurde (reine Daten, damit es sich ohne Browser testen lässt). */
export interface PadSnapshot {
  connected: boolean;
  axes: readonly number[];
  /** Druck je Taste 0..1. */
  buttons: readonly number[];
}

export class PadState {
  private prev: number[] = [];
  private now: readonly number[] = [];
  private axes: readonly number[] = [];
  connected = false;
  angleIndex: number;
  private jump = false;
  private dive = false;
  private melee = false;
  private interact = false;
  private use = false;
  private drop = false;
  private cycle = false;
  /** B beim Zielen (RB gehalten): abbrechen, das Item bleibt. */
  private itemCancelled = false;

  constructor(
    private readonly angleCount: number,
    defaultAngle: number,
  ) {
    this.angleIndex = defaultAngle;
  }

  /** Neuen Stand übernehmen; liefert die Befehle, die gerade gedrückt wurden. */
  update(snap: PadSnapshot): PadCommand[] {
    this.connected = snap.connected;
    this.prev = [...this.now];
    this.now = snap.buttons;
    this.axes = snap.axes;
    const pressed = (b: number) => (this.now[b] ?? 0) > 0.5 && (this.prev[b] ?? 0) <= 0.5;
    const released = (b: number) => (this.now[b] ?? 0) <= 0.5 && (this.prev[b] ?? 0) > 0.5;
    if (pressed(PAD.a)) this.jump = true;
    if (pressed(PAD.rb)) this.itemCancelled = false;
    if (pressed(PAD.b)) {
      if ((this.now[PAD.rb] ?? 0) > 0.5) this.itemCancelled = true;
      else this.dive = true;
    }
    if (pressed(PAD.x)) this.melee = true;
    if (pressed(PAD.y)) this.interact = true;
    if (released(PAD.rb) && !this.itemCancelled) this.use = true;
    if (pressed(PAD.right)) this.cycle = true;
    if (pressed(PAD.left)) this.drop = true;
    if (pressed(PAD.up)) this.angleIndex = clamp(this.angleIndex + 1, 0, this.angleCount - 1);
    if (pressed(PAD.down)) this.angleIndex = clamp(this.angleIndex - 1, 0, this.angleCount - 1);
    const commands: PadCommand[] = [];
    for (const [name, b] of [['start', PAD.start], ['back', PAD.back], ['a', PAD.a], ['up', PAD.up], ['down', PAD.down], ['left', PAD.left], ['right', PAD.right]] as const) {
      if (pressed(b)) commands.push(name);
    }
    return commands;
  }

  /** Flanken vergessen (z. B. wenn die Lobby-Tasten nicht dem Golfer gelten sollen). */
  clearEdges(): void {
    this.jump = this.dive = this.melee = this.interact = this.use = this.drop = this.cycle = false;
  }

  sample(dt: number, fineAim: boolean): PlayerIntent {
    const move = stick(this.axes[0] ?? 0, this.axes[1] ?? 0);
    const look = stick(this.axes[2] ?? 0, this.axes[3] ?? 0);
    const held = (b: number) => (this.now[b] ?? 0) > TRIGGER;
    const aiming = held(PAD.rb) && !this.itemCancelled;
    const intent: PlayerIntent = {
      moveX: move.x,
      moveY: -move.y,
      aimDelta: -look.x * (fineAim ? TURN_RATE_FINE : TURN_RATE) * dt,
      jump: this.jump,
      dive: this.dive,
      shotHeld: held(PAD.rt),
      angleIndex: this.angleIndex,
      melee: this.melee,
      useItem: this.use,
      dropItem: this.drop,
      itemSlot: -1,
      cycleItem: this.cycle,
      aimItem: aiming,
      // Rechter Stick hoch/runter: Zielfernrohr neigen bzw. Zielkreis verschieben.
      aimPitch: aiming ? -look.y * TURN_RATE_FINE * dt : 0,
      interact: this.interact,
      gas: held(PAD.rt),
      brake: held(PAD.lt),
    };
    this.clearEdges();
    return intent;
  }
}

/** Alle angeschlossenen Gamepads. */
export class Gamepads {
  readonly pads = new Map<number, PadState>();
  onCommand: (index: number, command: PadCommand) => void = () => {};
  onDisconnect: (index: number) => void = () => {};

  constructor(
    private readonly angleCount: number,
    private readonly defaultAngle: number,
  ) {}

  /** Einmal pro Bild. */
  poll(): void {
    const list = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    const seen = new Set<number>();
    for (const gp of list) {
      if (!gp || !gp.connected) continue;
      seen.add(gp.index);
      let pad = this.pads.get(gp.index);
      if (!pad) this.pads.set(gp.index, (pad = new PadState(this.angleCount, this.defaultAngle)));
      const commands = pad.update({ connected: true, axes: gp.axes, buttons: gp.buttons.map((b) => b.value || (b.pressed ? 1 : 0)) });
      for (const c of commands) this.onCommand(gp.index, c);
    }
    for (const [index, pad] of this.pads) {
      if (seen.has(index)) continue;
      this.pads.delete(index);
      pad.connected = false;
      this.onDisconnect(index);
    }
  }
}
