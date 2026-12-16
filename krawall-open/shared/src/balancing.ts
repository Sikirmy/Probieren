// Typisierung der Balancing-Datei. Alle Spielwerte stehen in data/balancing.json und
// lassen sich dort ohne Codeänderung tunen (Vite lädt das Display bei Änderungen neu).

import balancingJson from '../data/balancing.json';
import type { ItemTier, SurfaceType } from './models';

export interface SurfaceBalance {
  /** Konstante Rollverzögerung in m/s². Hänge, deren Hangabtrieb grösser ist, rollt der Ball hinunter. */
  rollDecel: number;
  /** Geschwindigkeitsabhängiger Anteil in 1/s. */
  rollDrag: number;
  /** Anteil der Aufprallgeschwindigkeit, der beim Aufsetzen zurückspringt. */
  bounce: number;
  /** Anteil der Vorwärtsgeschwindigkeit, der einen Aufprall übersteht. */
  impactKeep: number;
  /** Lauftempo-Faktor für Spieler (Sand: 0.5). */
  playerSpeedMul: number;
  /** Bodenhaftung der Spieler (Eis: sehr klein = rutschig). */
  playerGrip: number;
}

export interface ShotAngle {
  deg: number;
  /** Faktor auf shot.maxSpeed für diese Winkelstufe. */
  speedMul: number;
  label: string;
}

export interface Balancing {
  world: { gravity: number };
  player: {
    radius: number;
    height: number;
    runSpeed: number;
    groundAccel: number;
    /** Abbremsen ohne Stick-Eingabe (m/s²) – höher als groundAccel, damit der Golfer sofort steht. */
    groundDecel: number;
    /** Faktor auf die Beschleunigung beim Richtungswechsel (Stick gegen die Laufrichtung). */
    turnBoost: number;
    /** Anteil der Bodenbeschleunigung in der Luft (0.3 = 30 %). */
    airControl: number;
    gravity: number;
    /** Schwerkraft-Faktor im Fallen nach einem normalen Sprung (knackiger Bogen; nicht nach Sprungpilzen). */
    fallGravityMul: number;
    jumpSpeed: number;
    coyoteTime: number;
    jumpBuffer: number;
    turnRate: number;
    maxSlopeDeg: number;
    stepHeight: number;
    dive: {
      distance: number;
      duration: number;
      iframes: number;
      cooldown: number;
      hop: number;
      exitSpeedKeep: number;
    };
  };
  shot: {
    /** Maximaler Abstand Spieler–Ball zum Schlagen (m). */
    range: number;
    /** Sekunden von 0 auf 100 %. */
    chargeTime: number;
    /** Sekunden von 100 % bis overchargeMax. */
    overchargeTime: number;
    overchargeMax: number;
    minPower: number;
    /** Tempo = maxSpeed * power^exponent. Kleiner als 1 macht kurze Schläge besser dosierbar. */
    powerExponent: number;
    maxSpeed: number;
    angles: ShotAngle[];
    defaultAngle: number;
    /** Seitendrall bei voller Überladung (m/s² quer zur Flugrichtung). */
    overchargeSideAccel: number;
    overchargeYawJitterDeg: number;
    /** Anteil der Flugkurve, den die Vorschau zeigt. */
    previewFraction: number;
    /** Seitlicher Abstand zum Ball in der Schlaghaltung (m). */
    stanceOffset: number;
    /** Bälle, die schneller sind, kann man nicht schlagen. */
    maxBallSpeedToHit: number;
    cooldown: number;
    /** Hochabschlag: Liegt der Ball so hoch (m) über Gelände oder Wasser (schwebende Insel) … */
    highTeeMinHeight: number;
    /** … fliegt der Schlag um diesen Faktor schneller. */
    highTeeBoost: number;
  };
  ball: {
    radius: number;
    mass: number;
    /** Restitution an Wänden/Objekten. */
    wallRestitution: number;
    /** Aufprall langsamer als das (m/s senkrecht zum Boden) springt nicht. */
    bounceMinSpeed: number;
    minBounceOut: number;
    restSpeed: number;
    restTime: number;
    spinKeepOnBounce: number;
    /** Zusätzlicher Tempoverlust bei steilem Aufschlag (0 = keiner, 1 = senkrecht bleibt der Ball stehen). */
    steepImpactLoss: number;
    /** Schnellere fremde Bälle hauen Spieler um (Knockout-Stufe `ko`). */
    stunSpeed: number;
    ko: number;
  };
  hole: {
    radius: number;
    /** Langsamer als das und über dem Loch = eingelocht, sonst Lip-out. */
    captureSpeed: number;
    lipOutSpeedKeep: number;
    lipOutDeflectDeg: number[];
    lipOutHop: number;
    lipOutCooldown: number;
  };
  surfaces: Record<SurfaceType, SurfaceBalance>;
  respawn: {
    delay: number;
    /** true: Fällt der Spieler ins Wasser, kommt auch sein Ball an den Checkpoint. */
    ballResetsWithPlayer: boolean;
    penaltyStrokes: number;
    playerWaterDepth: number;
    ballWaterDepth: number;
  };
  checkpoint: { radius: number };
  melee: {
    range: number;
    cooldown: number;
    /** Knockout-Stufe (1 = leicht, 2 = mittel, 3 = stark). */
    ko: number;
    speedBoost: number;
    speedBoostDuration: number;
    /** Öffnungswinkel des Schwungs in Grad, um die Blickrichtung des Golfers. */
    arcDeg: number;
  };
  /** Sprungpilze: Abwurf von Spielern (vorwärts in Pilz-Richtung, hoch) und Hochprall des Balls in m/s. */
  pads: { forward: number; up: number; ballUp: number; cooldown: number };
  /**
   * Knockout: Wer getroffen wird, fliegt als Ragdoll davon. Stufe 1–3 = leicht, mittel, stark
   * (Flugweite auf ebenem Boden in m und Abflugwinkel).
   */
  knockout: {
    levels: { name: string; distance: number; angleDeg: number }[];
    /** Schwerkraft im Flug (etwas weniger als beim Springen: man fliegt schön lange). */
    gravity: number;
    /** Anteil des Tempos, der an Wänden bzw. beim ersten Aufschlag zurückprallt. */
    wallBounce: number;
    groundBounce: number;
    /** Ab diesem Aufschlag-Tempo (m/s) hüpft man noch einmal. */
    bounceMinSpeed: number;
    /** Wie schnell man am Boden ausrutscht (1/s). */
    slideFriction: number;
    /** Liegen und Aufstehen in s, danach so lange nicht treffbar. */
    lie: number;
    getUp: number;
    immuneAfter: number;
  };
  items: {
    slots: number;
    respawnTime: number;
    pickupRadius: number;
    tierWeights: Record<ItemTier, number>;
    /**
     * Rubber-Banding (linear nach Distanz zum Loch): Wer hinten liegt, bekommt Zuschläge auf seltene und epische
     * Items; wer vorn liegt, mehr gewöhnliche und epische nur mit `leaderEpicMul`.
     */
    rubberBand: { rareBonus: number; epicBonus: number; leaderEpicMul: number; leaderCommonBonus: number };
    /** Dauer des Item-Roulettes nach dem Einsammeln (s). */
    rouletteTime: number;
    /** Kürzer gehalten als das (s) = Antippen: sofort einsetzen, mit Zielhilfe auf den nächsten Gegner vor einem. */
    tapHoldTime: number;
    /** Zielhilfe beim Antippen: Gegner höchstens so weit (Grad) neben der Blickrichtung. */
    tapAssistDeg: number;
    /** Entfernung von Zielkreis und Sprungbogen beim Zielen: Startwert (0..1) und Änderung pro rad Ziehen. */
    aimDistDefault: number;
    aimDistRate: number;
  };
  wind: { accelPerStrength: number };
  match: {
    holes: number;
    introCountdown: number;
    timeLimitByPar: Record<string, number>;
    finishCountdown: number;
    overtime: number;
    resultDuration: number;
  };
  /** Bots: wie ungenau sie zielen und wie lange sie überlegen. */
  bots: {
    /** Streuung der Schlagrichtung in Grad (Standardabweichung) bei langen Schlägen bzw. Putts. */
    aimErrorDeg: number;
    puttErrorDeg: number;
    /** Relative Streuung der Schlagkraft. */
    powerError: number;
    puttPowerError: number;
    /** Bedenkzeit am Ball in s: [von, bis]. */
    thinkTime: number[];
    /** So oft sucht ein Bot seinen Weg neu (s). */
    repathInterval: number;
    /** Kommt ein Bot so lange nicht voran, springt er bzw. lässt sich zum Checkpoint zurücksetzen (s). */
    stuckTime: number;
    giveUpTime: number;
    /** Wahrscheinlichkeit, mit der ein Bot zuschlägt, wenn ihm jemand in die Quere kommt. */
    meleeChance: number;
    /** So lange zögert ein Bot, bevor er ein Item einsetzt (s): [von, bis]. */
    itemDelay: number[];
  };
  scoring: {
    placement: number[];
    underParPerStroke: number;
    par: number;
    knockout: number;
    multiKo: number;
    multiKoCount: number;
    multiKoWindow: number;
    notHoled: number;
    overtimeTimeout: number;
  };
}

/** Der Compiler prüft hier, dass die JSON-Datei alle Felder des Typs enthält. */
export const BALANCING: Balancing = balancingJson;

/** Tiefe Kopie zum gefahrlosen Verändern (Tests, Custom-Modus). */
export function cloneBalancing(): Balancing {
  return JSON.parse(JSON.stringify(balancingJson)) as Balancing;
}
