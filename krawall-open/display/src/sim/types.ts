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
  sneak: boolean;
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
  /** Item-Taste/-Karte gehalten: Vorschau zeigen, wen das gewählte Item treffen würde. */
  aimItem: boolean;
  /** Zielpunkt für Items mit Ziel auf der Karte (Luftschlag, Gewitter); null = vor dem Spieler. */
  itemTarget: { x: number; z: number } | null;
  /** Flanke: Kontext-Aktion (ins Cart ein-/aussteigen, Mine entschärfen). */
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
    sneak: false,
    angleIndex,
    melee: false,
    useItem: false,
    dropItem: false,
    itemSlot: -1,
    cycleItem: false,
    aimItem: false,
    itemTarget: null,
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
 * stunned = getroffen und gestunnt · blocked = an der Käseglocke abgeprallt · protected = dritter Treffer in
 * kurzer Folge: kein Stun, dafür kurz unverwundbar · dodged = im Hechtsprung ausgewichen · immune = gerade
 * nicht treffbar (unverwundbar, eingelocht, im Reset).
 */
export type HitResult = 'stunned' | 'blocked' | 'protected' | 'dodged' | 'immune';

/** 'manual' = vom Spieler selbst ausgelöster Reset (Dev-Hilfe). */
export type HazardReason = 'water' | 'abyss' | 'outOfBounds' | 'manual';

/** Ereignisse der Simulation für HUD, Effekte, Sound und (später) Handy-Feedback. */
export type SimEvent =
  | { type: 'shot'; playerId: PlayerId; power: number; angleDeg: number; pos: Vec3; boosted: boolean }
  | { type: 'chargeCancel'; playerId: PlayerId }
  | { type: 'bounce'; playerId: PlayerId; surface: SurfaceType; speed: number; pos: Vec3 }
  | { type: 'lipOut'; playerId: PlayerId; pos: Vec3 }
  | { type: 'holeIn'; playerId: PlayerId; strokes: number; time: number; pos: Vec3 }
  | { type: 'hazard'; playerId: PlayerId; reason: HazardReason; who: 'ball' | 'player'; pos: Vec3 }
  | { type: 'respawn'; playerId: PlayerId; pos: Vec3 }
  | { type: 'checkpoint'; playerId: PlayerId; index: number }
  | { type: 'jump'; playerId: PlayerId }
  | { type: 'dive'; playerId: PlayerId }
  /** Ein Spieler wurde getroffen (oder hat den Treffer abgewehrt). `by` = Verursacher, falls es einen gibt. */
  | { type: 'hit'; playerId: PlayerId; by: PlayerId | null; cause: HitCause; result: HitResult; stun: number; pos: Vec3 }
  | { type: 'melee'; playerId: PlayerId; hits: number }
  | { type: 'pickup'; playerId: PlayerId; itemId: string; pos: Vec3 }
  | { type: 'itemUse'; playerId: PlayerId; itemId: string; pos: Vec3 }
  /** Schuss des Korkenknallers: Linie von `from` bis `to`. */
  | { type: 'tracer'; playerId: PlayerId; from: Vec3; to: Vec3; hit: boolean }
  /** Ein Suchdackel hat `playerId` als Ziel erfasst. */
  | { type: 'lockOn'; playerId: PlayerId; by: PlayerId }
  | { type: 'rocketEnd'; pos: Vec3; reason: 'hit' | 'obstacle' | 'expired' }
  /** Tröööte: Kegel ab `pos` in Richtung `yaw`; `victims` haben ihren Schlag verzogen. */
  | { type: 'horn'; playerId: PlayerId; pos: Vec3; yaw: number; victims: PlayerId[] }
  /** Meilenstein 6: sichtbare Item-Wirkungen. */
  | { type: 'mine'; action: 'placed' | 'armed' | 'boom' | 'defused'; id: number; pos: Vec3; playerId: PlayerId | null }
  | { type: 'frost'; pos: Vec3; radius: number; water: boolean }
  | { type: 'strike'; action: 'warn' | 'boom'; id: number; pos: Vec3; radius: number; playerId: PlayerId }
  | { type: 'bolt'; pos: Vec3; radius: number; from: Vec3 }
  | { type: 'flash'; playerId: PlayerId; pos: Vec3; yaw: number; victims: PlayerId[] }
  | { type: 'freeze'; playerId: PlayerId; seconds: number }
  | { type: 'cart'; action: 'spawn' | 'enter' | 'exit' | 'ram' | 'gone' | 'sink'; cartId: number; playerId: PlayerId | null; pos: Vec3 }
  | { type: 'shove'; playerId: PlayerId; by: PlayerId; pos: Vec3 }
  | { type: 'reveal'; playerId: PlayerId }
  /** Donnerbüchse: Schrot-Kegel. */
  | { type: 'blastCone'; playerId: PlayerId; pos: Vec3; yaw: number; range: number; coneDeg: number };

export interface GroundHit {
  /** Abstand vom Startpunkt des Strahls nach unten. */
  dist: number;
  normal: Vec3;
  surface: SurfaceType;
}
