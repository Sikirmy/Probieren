// Tastatur + Maus als Eingabequelle zum Testen ohne Handy.
// Liefert pro Simulationsschritt denselben PlayerIntent wie später der Handy-Controller.

import { clamp } from '@krawall/shared';
import type { PlayerIntent } from '../sim/types';

/**
 * confirm: Lobby = Start, Loch-Ergebnis = überspringen, Endstand = nochmal
 * back: Lobby = letzten Bot entfernen, im Loch = Loch neu starten (Dev-Hilfe) · lobby: Match beenden
 * keyboardPlayer/bot: Tastatur-Spieler bzw. Bot in der Lobby
 */
export type KeyCommand =
  | 'confirm'
  | 'back'
  | 'lobby'
  | 'respawn'
  | 'debug'
  | 'wireframe'
  | 'shadows'
  | 'help'
  | 'join'
  | 'keyboardPlayer'
  | 'bot'
  | 'music'
  | 'sound'
  | 'camera';

const COMMAND_KEYS: Record<string, KeyCommand> = {
  Enter: 'confirm',
  Backspace: 'back',
  Escape: 'lobby',
  KeyR: 'respawn',
  KeyB: 'debug',
  KeyN: 'wireframe',
  KeyM: 'shadows',
  KeyH: 'help',
  KeyJ: 'join',
  KeyT: 'keyboardPlayer',
  KeyG: 'bot',
  KeyK: 'music',
  KeyL: 'sound',
  KeyO: 'camera',
};

const BLOCK_DEFAULT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace', 'Tab']);

/** Drehgeschwindigkeit der Zielrichtung per Tasten (rad/s): normal und fein im Schlag-Modus. */
const TURN_RATE = 2.4;
const TURN_RATE_FINE = 0.9;
const MOUSE_SENSITIVITY = 0.0028;

export class KeyboardInput {
  private readonly keys = new Set<string>();
  private jumpQueued = false;
  private diveQueued = false;
  private mouseTurn = 0;
  private mouseShot = false;
  private meleeQueued = false;
  private useQueued = false;
  private dropQueued = false;
  private cycleQueued = false;
  private interactQueued = false;
  private mouseLift = 0;
  /** C beim Zielen: Item-Taste gilt als abgebrochen, Loslassen setzt nichts ein. */
  private itemCancelled = false;
  angleIndex: number;
  onCommand: (command: KeyCommand) => void = () => {};

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly angleCount: number,
    defaultAngle: number,
  ) {
    this.angleIndex = defaultAngle;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
  }

  private get pointerLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (BLOCK_DEFAULT.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    switch (e.code) {
      case 'Space':
        this.jumpQueued = true;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.diveQueued = true;
        break;
      case 'KeyV':
        this.meleeQueued = true;
        break;
      case 'KeyX':
        // Antippen setzt sofort ein (Zielhilfe), Halten zielt, Loslassen feuert – wie die Item-Karte am Handy.
        this.itemCancelled = false;
        break;
      case 'KeyC':
        // Beim Zielen: abbrechen, das Item bleibt.
        if (this.keys.has('KeyX')) this.itemCancelled = true;
        break;
      case 'KeyZ':
        this.dropQueued = true;
        break;
      case 'KeyE':
        // Kontext: ins Cart ein-/aussteigen.
        this.interactQueued = true;
        break;
      case 'Tab':
        this.cycleQueued = true;
        break;
      case 'ArrowUp':
        // Beim Zielen mit einem Item heben/senken die Pfeile Zielfernrohr bzw. Zielkreis statt des Schlagwinkels.
        if (!this.keys.has('KeyX')) this.angleIndex = clamp(this.angleIndex + 1, 0, this.angleCount - 1);
        break;
      case 'ArrowDown':
        if (!this.keys.has('KeyX')) this.angleIndex = clamp(this.angleIndex - 1, 0, this.angleCount - 1);
        break;
      default: {
        const digit = /^Digit([1-9])$/.exec(e.code);
        if (digit && Number(digit[1]) <= this.angleCount) this.angleIndex = Number(digit[1]) - 1;
        const command = COMMAND_KEYS[e.code];
        if (command) this.onCommand(command);
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'KeyX' && this.keys.has('KeyX') && !this.itemCancelled) this.useQueued = true;
    this.keys.delete(e.code);
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.mouseShot = false;
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (e.button !== 0) return;
    // Erster Klick fängt die Maus (Umsehen), weitere Klicks sind der Schlag-Button.
    if (!this.pointerLocked) void this.canvas.requestPointerLock?.();
    else this.mouseShot = true;
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.mouseShot = false;
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (this.pointerLocked) {
      this.mouseTurn -= e.movementX * MOUSE_SENSITIVITY;
      this.mouseLift -= e.movementY * MOUSE_SENSITIVITY;
    }
  };

  /** Intent für einen Simulationsschritt der Länge dt. Flanken (Sprung, Hechtsprung) werden dabei verbraucht. */
  sample(dt: number, fineAim: boolean): PlayerIntent {
    const k = this.keys;
    const axis = (plus: string, minus: string) => (k.has(plus) ? 1 : 0) - (k.has(minus) ? 1 : 0);
    const turnKeys = (k.has('ArrowLeft') || k.has('KeyQ') ? 1 : 0) - (k.has('ArrowRight') ? 1 : 0);
    const aiming = k.has('KeyX') && !this.itemCancelled;
    const liftKeys = aiming ? (k.has('ArrowUp') ? 1 : 0) - (k.has('ArrowDown') ? 1 : 0) : 0;
    const intent: PlayerIntent = {
      moveX: axis('KeyD', 'KeyA'),
      moveY: axis('KeyW', 'KeyS'),
      aimDelta: turnKeys * (fineAim ? TURN_RATE_FINE : TURN_RATE) * dt + this.mouseTurn,
      jump: this.jumpQueued,
      dive: this.diveQueued,
      shotHeld: k.has('KeyF') || this.mouseShot,
      angleIndex: this.angleIndex,
      melee: this.meleeQueued,
      useItem: this.useQueued,
      dropItem: this.dropQueued,
      itemSlot: -1,
      cycleItem: this.cycleQueued,
      aimItem: aiming,
      aimPitch: liftKeys * TURN_RATE_FINE * dt + (aiming ? this.mouseLift : 0),
      interact: this.interactQueued,
      gas: false,
      brake: false,
    };
    this.interactQueued = false;
    this.jumpQueued = false;
    this.diveQueued = false;
    this.meleeQueued = false;
    this.useQueued = false;
    this.dropQueued = false;
    this.cycleQueued = false;
    this.mouseTurn = 0;
    this.mouseLift = 0;
    return intent;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
  }
}
