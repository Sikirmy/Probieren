// Eingabe eines Handys: sammelt die Nachrichten `in`, `btn`, `angle` und `item` und liefert pro
// Simulationsschritt denselben PlayerIntent wie die Tastatur.

import { HELD, clamp } from '@krawall/shared';
import type { ControllerToDisplay } from '@krawall/shared';
import type { PlayerIntent } from '../sim/types';

/** Kommt so lange kein Zustand mehr an, bleibt der Golfer stehen (Handy hängt, WLAN-Aussetzer). */
const STALE_MS = 400;
/** Anteil der noch offenen Zieldrehung, der pro Simulationsschritt angewendet wird. */
const AIM_SMOOTHING = 0.6;

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export class RemoteInput {
  private mx = 0;
  private my = 0;
  /** Letzter aufsummierter Zielwinkel des Handys; die Differenz ist die Drehung. */
  private lastAy: number | null = null;
  private pendingAim = 0;
  private shotHeld = false;
  /** Schlag-Button wurde gedrückt, aber noch von keinem Simulationsschritt gesehen. */
  private shotPressed = false;
  private jumpQueued = false;
  private diveQueued = false;
  private meleeQueued = false;
  private useQueued = false;
  private dropQueued = false;
  /** Zuletzt am Handy gewählter Item-Slot; -1 = noch keiner (das Display wählt selbst). */
  private itemSlot = -1;
  /** Item-Karte wird gehalten: Vorschau zeigen. */
  private aimItem = false;
  /** Letzte aufsummierte Neigung (Item-Karte hoch/runter ziehen) und was davon noch offen ist. */
  private lastAp: number | null = null;
  private pendingPitch = 0;
  private interactQueued = false;
  private gas = false;
  private brake = false;
  private lastStateAt = 0;
  /** Laufende Nummer der letzten Eingabe: Ältere (anderer Weg, überholt) werden verworfen. */
  private lastSeq: number | null = null;
  angleIndex: number;

  /** Zahl der Item-Slots (für die Prüfung der Nachrichten). */
  itemSlots = 3;

  constructor(
    private readonly angleCount: number,
    defaultAngle: number,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.angleIndex = defaultAngle;
  }

  /** Nachricht vom Handy verarbeiten. Alles wird geprüft – die Daten kommen aus dem Netz. */
  handle(msg: ControllerToDisplay): void {
    switch (msg.t) {
      case 'in': {
        if (!finite(msg.mx) || !finite(msg.my) || !finite(msg.ay) || !finite(msg.h)) return;
        // Kommen Eingaben auf zwei Wegen (WebRTC und Server), kann eine ältere die neuere überholen.
        // Ein grosser Rücksprung heisst dagegen: Das Handy hat neu geladen und zählt von vorn.
        if (finite(msg.s)) {
          if (this.lastSeq !== null && msg.s <= this.lastSeq && this.lastSeq - msg.s < 30) return;
          this.lastSeq = msg.s;
        }
        this.mx = clamp(msg.mx, -1, 1);
        this.my = clamp(msg.my, -1, 1);
        if (this.lastAy !== null) this.pendingAim += clamp(msg.ay - this.lastAy, -Math.PI, Math.PI);
        this.lastAy = msg.ay;
        if (finite(msg.ap)) {
          if (this.lastAp !== null) this.pendingPitch += clamp(msg.ap - this.lastAp, -Math.PI, Math.PI);
          this.lastAp = msg.ap;
        }
        this.shotHeld = (msg.h & HELD.shot) !== 0;
        this.gas = (msg.h & HELD.gas) !== 0;
        this.brake = (msg.h & HELD.brake) !== 0;
        this.lastStateAt = this.now();
        break;
      }
      case 'btn': {
        const down = msg.d === 1;
        if (msg.b === 'jump' && down) this.jumpQueued = true;
        else if (msg.b === 'dive' && down) this.diveQueued = true;
        else if (msg.b === 'shot') {
          this.shotHeld = down;
          if (down) this.shotPressed = true;
        }
        else if (msg.b === 'club' && down) this.meleeQueued = true;
        else if (msg.b === 'item' && down) this.useQueued = true;
        else if (msg.b === 'interact' && down) this.interactQueued = true;
        else if (msg.b === 'gas') this.gas = down;
        else if (msg.b === 'brake') this.brake = down;
        break;
      }
      case 'item': {
        // Item-Karte: Tippen setzt ein, Halten zeigt die Vorschau, nach oben ziehen wirft weg.
        if (!finite(msg.slot) || msg.slot < 0 || msg.slot >= this.itemSlots) return;
        this.itemSlot = Math.floor(msg.slot);
        this.aimItem = msg.a === 'aim';
        if (msg.a === 'use') this.useQueued = true;
        else if (msg.a === 'drop') this.dropQueued = true;
        break;
      }
      case 'angle':
        if (finite(msg.i)) this.angleIndex = clamp(Math.round(msg.i), 0, this.angleCount - 1);
        break;
      default:
        break;
    }
  }

  /** Verbindung weg oder neu: nichts mehr gedrückt halten, Zielwinkel neu einmessen. */
  reset(): void {
    this.mx = this.my = 0;
    this.pendingAim = 0;
    this.lastAy = null;
    this.lastAp = null;
    this.pendingPitch = 0;
    this.shotHeld = false;
    this.shotPressed = false;
    this.jumpQueued = this.diveQueued = false;
    this.meleeQueued = this.useQueued = this.dropQueued = false;
    this.itemSlot = -1;
    this.aimItem = false;
    this.interactQueued = this.gas = this.brake = false;
  }

  /** Intent für einen Simulationsschritt. Flanken (Sprung, Hechtsprung) werden dabei verbraucht. */
  sample(): PlayerIntent {
    const stale = this.now() - this.lastStateAt > STALE_MS;
    if (stale) {
      this.mx = this.my = 0;
      this.shotHeld = false;
      this.gas = this.brake = false;
    }
    // Der Zustand kommt mit 30 Hz, die Simulation läuft mit 60 Hz: Drehung über wenige Schritte
    // verteilen, damit die Kamera nicht ruckelt.
    let aimDelta = this.pendingAim * AIM_SMOOTHING;
    if (Math.abs(this.pendingAim) < 1e-4) aimDelta = this.pendingAim;
    this.pendingAim -= aimDelta;
    let pitchDelta = this.pendingPitch * AIM_SMOOTHING;
    if (Math.abs(this.pendingPitch) < 1e-4) pitchDelta = this.pendingPitch;
    this.pendingPitch -= pitchDelta;

    const intent: PlayerIntent = {
      moveX: this.mx,
      moveY: this.my,
      aimDelta,
      jump: this.jumpQueued,
      dive: this.diveQueued,
      // Ein sehr kurzer Tipp (Drücken und Loslassen zwischen zwei Schritten) zählt trotzdem als Druck.
      shotHeld: this.shotHeld || this.shotPressed,
      angleIndex: this.angleIndex,
      melee: this.meleeQueued,
      useItem: this.useQueued,
      dropItem: this.dropQueued,
      itemSlot: this.itemSlot,
      cycleItem: false,
      // Hängt das Handy, verschwindet auch die Vorschau.
      aimItem: this.aimItem && !stale,
      aimPitch: this.aimItem && !stale ? pitchDelta : 0,
      interact: this.interactQueued,
      gas: this.gas,
      brake: this.brake,
    };
    this.interactQueued = false;
    // Die Slot-Wahl gilt einmal: Danach darf das Display selbst weiterschalten (z. B. wenn ein Slot leer wird).
    this.itemSlot = -1;
    this.shotPressed = false;
    this.jumpQueued = false;
    this.diveQueued = false;
    this.meleeQueued = false;
    this.useQueued = false;
    this.dropQueued = false;
    return intent;
  }
}
