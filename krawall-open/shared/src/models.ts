// Datenmodelle: Player, Ball, Item, Hole, MatchState.
// Die Simulation läuft ausschliesslich auf dem Display; diese Typen beschreiben deren Zustand
// und die Daten-Dateien (Löcher, Items, Balancing), aus denen sie gespeist wird.

import type { Vec2, Vec3 } from './math';

// ───────────────────────── Grundtypen ─────────────────────────

export type PlayerId = string;

export type SurfaceType = 'fairway' | 'green' | 'rough' | 'sand' | 'ice' | 'wood' | 'rock' | 'water';

/** Reihenfolge = Index im Terrain-Raster (Uint8). Nur hinten anfügen. */
export const SURFACE_TYPES: readonly SurfaceType[] = [
  'fairway',
  'green',
  'rough',
  'sand',
  'ice',
  'wood',
  'rock',
  'water',
];

export type Biome = 'wald' | 'strand' | 'wueste' | 'schnee' | 'stadt' | 'vulkan';

export type ItemTier = 'common' | 'rare' | 'epic';

/** Wofür ein Item gut ist – bestimmt Farbe und Gruppe auf Handy und Kachel. */
export type ItemCategory = 'angriff' | 'schutz' | 'bewegung' | 'schlag';

/**
 * Wie ein Item eingesetzt wird:
 * self = wirkt sofort auf dich · aim = in Blickrichtung (halten zeigt die Vorschau) · auto = sucht sich das Ziel
 * selbst · map = Zielpunkt auf der Minikarte · place = wird vor dir abgelegt.
 */
/** self = wirkt auf einen selbst · aim = Linie/Kegel/Bogen · auto = sucht das Ziel · area = Zielkreis · place = vor die Füsse · scope = Zielfernrohr (Sniper). */
export type ItemUse = 'self' | 'aim' | 'auto' | 'area' | 'place' | 'scope';

// ───────────────────────── Spieler ─────────────────────────

/** Reine Kosmetik, keine Stat-Upgrades. */
export interface Cosmetics {
  outfit: string;
  hat: string;
  face: string;
  clubSkin: string;
  ballTrail: string;
}

/** Liegt im localStorage des Handys und wird beim Beitreten mitgeschickt. */
export interface PlayerProfile {
  name: string;
  /** Index in PLAYER_COLORS. */
  color: number;
  /** Id aus CHARACTERS. */
  character: string;
  cosmetics: Cosmetics;
}

/** Spieler aus Sicht der Lobby (Display ist die Quelle, Handys bekommen Kopien). */
export interface LobbyPlayer {
  id: PlayerId;
  profile: PlayerProfile;
  role: 'player' | 'spectator';
  ready: boolean;
  isVip: boolean;
  isBot: boolean;
  /** false = Handy getrennt, Golfer bleibt stehen (Reconnect-Fenster läuft). */
  connected: boolean;
  team: number | null;
}

export type PlayerMode =
  | 'normal' // läuft, springt
  | 'dive' // Hechtsprung (i-Frames)
  | 'stunned' // Taumeln/Ragdoll, keine Eingabe
  | 'respawning' // wartet auf Reset am Checkpoint
  | 'driving' // Fahrer im Golfcart
  | 'passenger' // Mitfahrer im Golfcart
  | 'finished'; // eingelocht -> Zuschauer, nicht mehr treffbar

export type EffectKind =
  | 'speed' // Kaffee / Nahkampf-Boost
  | 'shield' // Magnetschild
  | 'giant' // Riesen-Snack
  | 'invisible' // Rauchbombe
  | 'blind' // Blitzkamera
  | 'rocketClub' // Feuerschläger: brennt (Nahkampf) und/oder nächster Schlag ist ein Feuerball
  | 'invulnerable'; // Schutz nach 3. Treffer

export interface ActiveEffect {
  kind: EffectKind;
  /** Restdauer in Sekunden. */
  left: number;
  /** Wer den Effekt ausgelöst hat (für Killfeed/Scoring). */
  source?: PlayerId;
}

/** Autoritativer Zustand eines Golfers in der Simulation. */
export interface PlayerState {
  id: PlayerId;
  /** Position der Füsse in Weltkoordinaten (m). */
  pos: Vec3;
  vel: Vec3;
  /** Blickrichtung des Körpers (rad, 0 = +Z). */
  yaw: number;
  /** Kamera-/Zielrichtung (rad). Schläge gehen in diese Richtung. */
  aimYaw: number;
  mode: PlayerMode;
  grounded: boolean;
  surface: SurfaceType | null;

  // Schlag
  /** true, wenn der eigene Ball in Schlagreichweite liegt. */
  inShotRange: boolean;
  /** null = lädt nicht; sonst 0..overchargeMax (1.0 = 100 %). */
  charge: number | null;
  /** Index in balancing.shot.angles. */
  angleIndex: number;
  strokes: number;

  // Reset
  /** Index des zuletzt aktivierten Checkpoints, -1 = Abschlag. */
  checkpoint: number;
  respawnLeft: number;

  // Kampf (ab Meilenstein 5)
  stunLeft: number;
  iframesLeft: number;
  diveCooldown: number;
  meleeCooldown: number;
  effects: ActiveEffect[];

  // Items (ab Meilenstein 5)
  items: (string | null)[];
  selectedSlot: number;
  cartId: number | null;

  // Loch-Fortschritt
  /** Sekunden seit Lochstart beim Einlochen, sonst null. */
  holedAt: number | null;
}

// ───────────────────────── Ball ─────────────────────────

export type BallPhase =
  | 'resting' // liegt still
  | 'moving' // rollt oder fliegt
  | 'holed' // im Loch
  | 'respawning'; // wird am Checkpoint neu gesetzt

export interface BallState {
  ownerId: PlayerId;
  pos: Vec3;
  vel: Vec3;
  phase: BallPhase;
  grounded: boolean;
  surface: SurfaceType | null;
  /** Seitendrall durch Overcharge: Querbeschleunigung in m/s² (+ = nach rechts). */
  sideAccel: number;
  lastHitBy: PlayerId | null;
}

// ───────────────────────── Items ─────────────────────────

/** Eintrag in data/items.json. Jede Wirkung ist über `params` einstellbar. */
export interface ItemDef {
  id: string;
  /** Eigener Name im Spiel. */
  name: string;
  /** Was es tut, in zwei, drei Worten (steht auf der Item-Karte unter dem Icon). */
  short: string;
  /** Platzhalter-Icon (Emoji) für Handy und Kachel-HUD. */
  icon: string;
  tier: ItemTier;
  /**
   * Wie oft es aus der Box kommt (Anteil, alle Items zusammen etwa 100). Die Seltenheit verschiebt das nur noch
   * beim Rubber-Banding: Wer hinten liegt, bekommt seltene und epische Items häufiger.
   */
  weight: number;
  category: ItemCategory;
  use: ItemUse;
  /** Kurzbeschreibung fürs Handy. */
  description: string;
  /** Kampf-Item: wird im Modus "Pure Golf" deaktiviert. */
  combat: boolean;
  /** Braucht einen Zielpunkt auf der Minikarte des Handys. */
  targeted: boolean;
  /** Zahlenwerte der Wirkung (Dauer, Radius, Stun, ...). */
  params: Record<string, number>;
}

/** Einzelne Item-Box an einem festen Spawnpunkt. */
export interface ItemCrateState {
  spawnIndex: number;
  /** 0 = liegt bereit; sonst Sekunden bis zum Respawn. */
  respawnLeft: number;
}

/** Aktives Objekt in der Welt (Projektil, Mine, Wolke, fallengelassenes Item, ...). */
export interface WorldEntityState {
  id: number;
  kind: string;
  ownerId: PlayerId | null;
  pos: Vec3;
  vel: Vec3;
  /** Restlebensdauer in Sekunden. */
  ttl: number;
  data: Record<string, number>;
}

// ───────────────────────── Loch & Kurs ─────────────────────────

/** Gemeinsame Felder der Terrain-Operationen. Reihenfolge im Array = Malreihenfolge. */
interface TerrainShapeBase {
  /** Untergrund innerhalb der Form. */
  surface?: SurfaceType;
  /** Absolute Zielhöhe innerhalb der Form; läuft nach aussen über `blend` Meter aus. */
  h?: number;
  /** Relative Höhenänderung (Hügel > 0, Mulde < 0); baut sich nach innen über `blend` Meter auf. */
  dh?: number;
  blend?: number;
}

export interface TerrainEllipse extends TerrainShapeBase {
  op: 'ellipse';
  x: number;
  z: number;
  rx: number;
  rz: number;
  /** Drehung in Grad um die Y-Achse. */
  rot?: number;
  /** Gefälle der Zielhöhe in m pro m: [in X, in Z] (z. B. geneigtes Grün). */
  slope?: [number, number];
}

export interface TerrainRect extends TerrainShapeBase {
  op: 'rect';
  x: number;
  z: number;
  w: number;
  d: number;
  rot?: number;
  slope?: [number, number];
}

export interface TerrainPath extends TerrainShapeBase {
  op: 'path';
  /** Stützpunkte [x, z] oder [x, z, höhe]. Mit Höhen entsteht ein Weg mit Gefälle. */
  pts: ([number, number] | [number, number, number])[];
  /** Breite in m. */
  w: number;
}

export interface TerrainNoise {
  op: 'noise';
  amp: number;
  /** Wellenlänge in m. */
  scale: number;
  seed: number;
}

export type TerrainOp = TerrainEllipse | TerrainRect | TerrainPath | TerrainNoise;

/** Festes Objekt mit Kollision (Brücke, Mauer, Fels, Rampe) oder ein Sprungpilz (`pad`). */
export interface PropDef {
  /** island = schwebende Insel (Kollision wie cylinder: [radius, dicke], `y` = Mitte). */
  type: 'box' | 'cylinder' | 'pad' | 'island';
  x: number;
  z: number;
  /** Absolute Höhe der Objektmitte. Fehlt sie, steht das Objekt auf dem Terrain. */
  y?: number;
  /** box: Kantenlängen [x, y, z]; cylinder, pad und island: [radius, höhe]. */
  size: number[];
  /** Drehung um Y in Grad (pad: Richtung, in die er schleudert; 0 = +Z). */
  rot?: number;
  /** Nur pad: Abwurf [vorwärts, hoch] in m/s. Standard aus balancing.pads. */
  launch?: [number, number];
  /** Neigung um die lokale X-Achse in Grad (Rampen). */
  pitch?: number;
  surface: SurfaceType;
  color?: string;
}

/** Verteilte Deko mit Kollision (Bäume, Felsen), deterministisch aus dem Seed erzeugt. */
export interface ScatterDef {
  kind: 'tree' | 'rock';
  count: number;
  seed: number;
  /** Nur auf diesen Untergründen. */
  surfaces: SurfaceType[];
  /** Mindestabstand zu allen anderen Untergründen (hält Spielbahnen frei). */
  clearance: number;
  minSpacing: number;
  scale: [number, number];
}

/** Bewegliche Plattform: pendelt weich zwischen Start und Start + `path` hin und her. */
export interface MoverDef {
  /** Mitte der Plattform am Start. */
  x: number;
  y: number;
  z: number;
  /** Kantenlängen [x, y, z]. */
  size: [number, number, number];
  /** Weg zum anderen Ende [dx, dy, dz]. */
  path: [number, number, number];
  /** Sekunden für einmal hin und zurück. */
  period: number;
  /** Startversatz im Takt (0–1). */
  phase?: number;
  /** Drehung um Y in Grad. */
  rot?: number;
  surface: SurfaceType;
  /** Aussehen: Holzfloss, schwebende Grasinsel, Eisscholle, Sandsteinplatte oder Basaltplatte mit Glutritzen. */
  look: 'floss' | 'insel' | 'scholle' | 'platte' | 'basalt';
}

/** Grosses Wahrzeichen am Rand des Lochs – nur Grafik, keine Kollision. */
export type LandmarkKind =
  | 'windmuehle'
  | 'pilzhaus'
  | 'baumriese'
  | 'riesenkaktus'
  | 'felsbogen'
  | 'sonnentempel'
  | 'schneemann'
  | 'eisschloss'
  | 'seilbahn'
  | 'leuchtturm'
  | 'sandburg'
  | 'wrack'
  | 'feuerberg'
  | 'schmiede'
  | 'glutturm';

export interface LandmarkDef {
  kind: LandmarkKind;
  x: number;
  z: number;
  /** Drehung um Y in Grad (0 = Vorderseite schaut nach -Z, zum Abschlag). */
  rot?: number;
  scale?: number;
}

export type HazardKind = 'abyss' | 'water' | 'traffic';

/** Zusätzliche Gefahrenzone (Quader), z. B. Abgrund oder Strasse mit Verkehr. */
export interface HazardVolume {
  kind: HazardKind;
  min: Vec3;
  max: Vec3;
}

/**
 * Trickschuss-Tor: ein schwebender Ring. Fliegt ein Ball (oder springt ein Spieler) in Pfeilrichtung hindurch,
 * schiesst ihn das Tor im hohen Bogen zur Landezone – eine Abkürzung für gekonnte Schüsse. Mit Propeller im Ring
 * kommt nur durch, wer die Lücke trifft; sonst prallt der Ball zurück.
 */
export interface GateDef {
  x: number;
  /** Absolute Höhe der Ringmitte. */
  y: number;
  z: number;
  radius: number;
  /** Richtung, in die man durch muss (Grad, 0 = +Z). */
  rot: number;
  /** Landepunkt des Turbo-Flugs. */
  target: Vec2;
  /** Propeller im Ring: Zahl der Flügel (fehlt = freier Ring). */
  blades?: number;
  /** Umdrehungen pro Sekunde (Standard 0,3). */
  spin?: number;
}

/** Reihe aus Item-Boxen quer über den Weg. */
export interface ItemRow {
  x: number;
  z: number;
  count: number;
  angle?: number;
  spacing?: number;
}

/** Ein Loch als Daten-Datei (data/courses/<kurs>/<loch>.json). */
export interface HoleDef {
  id: string;
  name: string;
  biome: Biome;
  par: 3 | 4 | 5;
  /** Überschreibt das Zeitlimit aus dem Balancing (Sekunden). */
  timeLimit?: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Rasterweite des Terrains in m. */
  cell: number;
  /** Höhe des Wasserspiegels oder null (kein Wasser). */
  waterLevel: number | null;
  /** Alles darunter gilt als Abgrund. */
  killY: number;
  base: { height: number; surface: SurfaceType };
  /** Ansteigender Wall am Rand, hält Bälle im Feld. */
  border?: { width: number; height: number };
  /** Uferstreifen: Rough knapp über dem Wasser wird zu diesem Untergrund. */
  shore?: { surface: SurfaceType; height: number };
  terrain: TerrainOp[];
  props: PropDef[];
  scatter: ScatterDef[];
  /** Abschlag; `yaw` in Grad (0 = +Z). Die Startplätze stehen quer zur Blickrichtung. */
  tee: { x: number; z: number; yaw: number; spacing?: number };
  hole: Vec2;
  /** 2–4 Checkpoints, Aktivierung durch Durchlaufen. */
  checkpoints: Vec2[];
  /** Einzelne Item-Boxen an riskanten Stellen und Abkürzungen. */
  itemSpawns: Vec2[];
  /**
   * Reihen aus 3–5 Item-Boxen quer über den Weg. `angle` = Richtung der Reihe in Grad (0 = entlang +Z);
   * ohne Angabe quer zur Richtung aufs Loch. `spacing` = Abstand der Boxen in m (Standard 2,6).
   */
  itemRows?: ItemRow[];
  hazards: HazardVolume[];
  /** Bewegliche Plattformen (Flösse, schwebende Platten). */
  movers?: MoverDef[];
  /** Wahrzeichen des Lochs. */
  landmark?: LandmarkDef;
  /** Trickschuss-Tore (Abkürzungen für Ball und Spieler). */
  gates?: GateDef[];
  /** Windstärke 0–3; pro Loch wird ein Wert aus dem Bereich gewürfelt. */
  wind: { min: number; max: number };
}

export interface CourseDef {
  id: string;
  name: string;
  biome: Biome;
  /** Loch-Ids in Spielreihenfolge. */
  holes: string[];
}

// ───────────────────────── Match ─────────────────────────

export type GameMode = 'ffa' | 'teams' | 'pure' | 'custom';
export type CameraMode = 'split' | 'overview';

/** Lobby-Einstellungen; der VIP ändert sie vom Handy. */
export interface MatchSettings {
  mode: GameMode;
  courseId: string;
  holes: 3 | 6 | 9 | 18;
  camera: CameraMode;
  wind: boolean;
  melee: boolean;
  /** Item-Id -> an/aus. Fehlt eine Id, gilt sie als an. */
  items: Record<string, boolean>;
  itemRespawn: number;
  teamCount: 2 | 3 | 4;
  friendlyFire: boolean;
  bots: number;
  shadows: boolean;
  /** Custom: Faktor auf alle Zeitlimits (Loch, Schlussphase, Verlängerung). */
  timeScale: number;
  /** Musik auf dem Display. */
  music: boolean;
}

export type MatchPhase =
  | 'lobby'
  | 'settings'
  | 'holeIntro'
  | 'playing'
  | 'finishCountdown'
  | 'overtime'
  | 'holeResult'
  | 'matchResult';

export type ScoreReason = 'placement' | 'underPar' | 'par' | 'knockout' | 'multiKo' | 'notHoled' | 'overtimeTimeout';

/** Eine Zeile im Punkte-Breakdown – jeder vergebene Punkt bekommt eine Erklärung. */
export interface ScoreLine {
  reason: ScoreReason;
  points: number;
  /** z. B. "2. Platz", "2 unter Par", "3 Knockouts". */
  detail: string;
}

export interface HoleResultRow {
  playerId: PlayerId;
  /** Platz beim Einlochen (1 = Erster) oder null. */
  place: number | null;
  strokes: number;
  /** Sekunden bis zum Einlochen oder null. */
  time: number | null;
  lines: ScoreLine[];
  holePoints: number;
  totalPoints: number;
}

export interface MatchPlayerState {
  playerId: PlayerId;
  team: number | null;
  totalPoints: number;
  /** Punkte je gespieltem Loch. */
  holePoints: number[];
  knockouts: number;
}

export interface WindState {
  /** Richtung, in die der Wind weht (rad, 0 = +Z). */
  dir: number;
  /** 0–3. */
  strength: number;
}

export interface MatchState {
  phase: MatchPhase;
  settings: MatchSettings;
  /** Index des aktuellen Lochs in `holeOrder`. */
  holeIndex: number;
  holeOrder: string[];
  /** Sekunden bis zum Ende der aktuellen Phase (Countdowns), sonst 0. */
  phaseLeft: number;
  /** Sekunden seit Lochstart. */
  holeTime: number;
  wind: WindState;
  players: Record<PlayerId, MatchPlayerState>;
  /** Reihenfolge des Einlochens im aktuellen Loch. */
  finishOrder: PlayerId[];
  lastResults: HoleResultRow[];
}

export const DEFAULT_COSMETICS: Cosmetics = {
  outfit: 'standard',
  hat: 'standard',
  face: 'standard',
  clubSkin: 'standard',
  ballTrail: 'keiner',
};

export const DEFAULT_SETTINGS: MatchSettings = {
  mode: 'ffa',
  courseId: 'wald',
  // Die Vorgabe nennt 9 als Standard; solange es erst drei Löcher gibt, ist ein Durchgang der Standard.
  holes: 3,
  camera: 'split',
  wind: true,
  melee: true,
  items: {},
  itemRespawn: 4,
  teamCount: 2,
  friendlyFire: false,
  bots: 0,
  shadows: true,
  timeScale: 1,
  music: true,
};
