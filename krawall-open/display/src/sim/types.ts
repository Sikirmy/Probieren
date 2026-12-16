import type { PlayerId, SurfaceType, Vec3 } from '@krawall/shared';

/**
 * Was ein Spieler in einem Simulationsschritt will. Tastatur, Gamepad, Handy und Bots
 * liefern alle dieses Format – die Simulation kennt die Quelle nicht.
 */
export interface PlayerIntent {
  /** Bewegung relativ zur Kamera, -1..1 (x = rechts, y = vorwärts). */
  moveX: number;
  moveY: number;
  /** Drehung der Zielrichtung in diesem Schritt (rad, + = nach links). */
  aimDelta: number;
  /** Flanken: nur im Schritt des Tastendrucks true. */
  jump: boolean;
  dive: boolean;
  /** Schlag-Button gehalten. */
  shotHeld: boolean;
  /** Gewünschte Winkelstufe. */
  angleIndex: number;
  /** Flanke: Schlägerschwung (Nahkampf). */
  melee: boolean;
  /** Flanke: gewähltes Item einsetzen. */
  useItem: boolean;
  /** Flanke: gewähltes Item wegwerfen (macht den Slot frei). */
  dropItem: boolean;
  /** Gewünschter Item-Slot oder -1 (unverändert). */
  itemSlot: number;
  /** Flanke: zum nächsten belegten Slot weiterschalten (Tastatur). */
  cycleItem: boolean;
  /**
   * Item-Taste/-Karte gehalten = zielen (Vorschau, Zielfernrohr). Loslassen (useItem ohne aimItem) feuert;
   * wer kürzer hält als `tapHoldTime`, hat nur angetippt: sofort einsetzen, mit Zielhilfe.
   */
  aimItem: boolean;
  /** Beim Zielen: Neigung (Zielfernrohr) bzw. Entfernung (Zielkreis, Sprungbogen) ändern, rad, + = hoch/weiter. */
  aimPitch: number;
  /** Flanke: Kontext-Aktion (ins Cart ein-/aussteigen). */
  interact: boolean;
  /** Im Cart: Gas und Bremse gehalten (zusätzlich zum Joystick). */
  gas: boolean;
  brake: boolean;
}

export function idleIntent(angleIndex = 0): PlayerIntent {
  return {
    moveX: 0,
    moveY: 0,
    aimDelta: 0,
    jump: false,
    dive: false,
    shotHeld: false,
    angleIndex,
    melee: false,
    useItem: false,
    dropItem: false,
    itemSlot: -1,
    cycleItem: false,
    aimItem: false,
    aimPitch: 0,
    interact: false,
    gas: false,
    brake: false,
  };
}

/** Wodurch ein Spieler getroffen wurde: Schläger, fremder Ball oder die Id eines Items. */
export type HitCause = 'melee' | 'ball' | string;

/** Art des Treffers – bestimmt, ob die i-Frames des Hechtsprungs ihn abwehren. */
export type HitKind = 'melee' | 'ball' | 'projectile' | 'hitscan' | 'blast' | 'cart';

/**
 * Was ein Treffer bewirkt hat:
 * knocked = getroffen, fliegt als Ragdoll davon · blocked = an der Käseglocke abgeprallt · dodged = im
 * Hechtsprung ausgewichen · immune = gerade nicht treffbar (fliegt schon, liegt, steht gerade auf, eingelocht,
 * im Reset).
 */
export type HitResult = 'knocked' | 'blocked' | 'dodged' | 'immune';

/** Knockout-Stufe: 1 = leicht (~5 m), 2 = mittel (~15 m), 3 = stark (~30 m). */
export type KoLevel = 1 | 2 | 3;

/** 'manual' = vom Spieler selbst ausgelöster Reset (Dev-Hilfe). */
export type HazardReason = 'water' | 'abyss' | 'outOfBounds' | 'manual';

/** Ereignisse der Simulation für HUD, Effekte, Sound und (später) Handy-Feedback. */
export type SimEvent =
  | { type: 'shot'; playerId: PlayerId; power: number; angleDeg: number; pos: Vec3; boosted: boolean; highTee?: boolean }
  /** Trickschuss-Tor: durchgeflogen (Ball oder Spieler) oder am Propeller abgeprallt. */
  | { type: 'gate'; action: 'pass' | 'block'; index: number; playerId: PlayerId; who: 'ball' | 'player'; pos: Vec3 }
  | { type: 'chargeCancel'; playerId: PlayerId }
  | { type: 'bounce'; playerId: PlayerId; surface: SurfaceType; speed: number; pos: Vec3 }
  | { type: 'lipOut'; playerId: PlayerId; pos: Vec3 }
  | { type: 'holeIn'; playerId: PlayerId; strokes: number; time: number; pos: Vec3 }
  | { type: 'hazard'; playerId: PlayerId; reason: HazardReason; who: 'ball' | 'player'; pos: Vec3 }
  | { type: 'respawn'; playerId: PlayerId; pos: Vec3 }
  | { type: 'checkpoint'; playerId: PlayerId; index: number }
  | { type: 'jump'; playerId: PlayerId }
  | { type: 'pad'; playerId: PlayerId; index: number; pos: Vec3; who: 'player' | 'ball' }
  | { type: 'dive'; playerId: PlayerId }
  /** Ein Spieler wurde getroffen (oder hat den Treffer abgewehrt). `by` = Verursacher, falls es einen gibt. */
  | { type: 'hit'; playerId: PlayerId; by: PlayerId | null; cause: HitCause; result: HitResult; ko: number; pos: Vec3 }
  /** Ausgeknockt: prallt an einer Wand ab bzw. schlägt am Boden auf (bounce = hüpft noch einmal). */
  | { type: 'koWall'; playerId: PlayerId; pos: Vec3; speed: number }
  | { type: 'koLand'; playerId: PlayerId; pos: Vec3; speed: number; bounce: boolean }
  | { type: 'melee'; playerId: PlayerId; hits: number; fire?: boolean }
  /** Item-Box geplatzt: Das Roulette beginnt. */
  | { type: 'crateBreak'; playerId: PlayerId; index: number; pos: Vec3 }
  /** Roulette zu Ende: Das Item liegt im Slot. */
  | { type: 'pickup'; playerId: PlayerId; itemId: string; pos: Vec3 }
  | { type: 'itemUse'; playerId: PlayerId; itemId: string; pos: Vec3 }
  /** Schuss (Korkenknaller, Adlerauge): Linie von `from` bis `to`. */
  | { type: 'tracer'; playerId: PlayerId; from: Vec3; to: Vec3; hit: boolean; itemId: string }
  /** Zielfernrohr zu früh losgelassen: kein Schuss, die Munition bleibt. */
  | { type: 'scopeCancel'; playerId: PlayerId }
  /** Ein Suchdackel hat `playerId` als Ziel erfasst. */
  | { type: 'lockOn'; playerId: PlayerId; by: PlayerId }
  | { type: 'rocketEnd'; pos: Vec3; reason: 'hit' | 'obstacle' | 'expired' }
  /** Knallrohr-Rakete explodiert. */
  | { type: 'explosion'; pos: Vec3; radius: number; playerId: PlayerId; victims: PlayerId[]; fire?: boolean }
  /** Knallrohr abgefeuert (Mündungsfeuer, Rückstoss). */
  | { type: 'rocketFire'; playerId: PlayerId; pos: Vec3; yaw: number }
  /** Bauchklatscher: Abflug und Aufprall mit Schockwelle. */
  | { type: 'slam'; action: 'start' | 'impact'; playerId: PlayerId; pos: Vec3; radius: number; victims: PlayerId[] }
  /** Meilenstein 6: sichtbare Item-Wirkungen. */
  | { type: 'strike'; action: 'warn' | 'boom'; id: number; pos: Vec3; radius: number; playerId: PlayerId }
  | { type: 'bolt'; pos: Vec3; radius: number; from: Vec3 }
  | { type: 'flash'; playerId: PlayerId; pos: Vec3; yaw: number; victims: PlayerId[] }
  | { type: 'cart'; action: 'spawn' | 'enter' | 'exit' | 'ram' | 'gone' | 'sink'; cartId: number; playerId: PlayerId | null; pos: Vec3 }
  | { type: 'shove'; playerId: PlayerId; by: PlayerId; pos: Vec3 }
  | { type: 'reveal'; playerId: PlayerId }
  /** Donnerbüchse: Schrot-Kegel; `hits` = wie viele weggeflogen sind, `air` = Schuss in der Luft (Sprung-Boost). */
  | { type: 'blastCone'; playerId: PlayerId; pos: Vec3; yaw: number; range: number; coneDeg: number; hits: number; air: boolean };

export interface GroundHit {
  /** Abstand vom Startpunkt des Strahls nach unten. */
  dist: number;
  normal: Vec3;
  surface: SurfaceType;
}
