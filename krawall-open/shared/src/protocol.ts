// Alle Nachrichten zwischen Handy (Controller), Relay-Server und Display.
//
// Zwei Ebenen:
//  1. Relay-Ebene  (`t` beginnt mit "relay.") – versteht der Server: Räume, Beitritt, Reconnect, Signaling.
//  2. Spiel-Ebene  (alles andere)             – für den Server undurchsichtig, er leitet nur weiter.
//
// Handy -> Display:  Das Handy schickt Spiel-Nachrichten direkt; der Server verpackt sie als `relay.from`.
// Display -> Handy:  Das Display schickt `relay.to`; der Server stellt die innere Nachricht `m` zu.
//
// Format: JSON-Text pro WebSocket-Frame. Feldnamen der 30-Hz-Nachricht `in` sind bewusst kurz.

import type { FairFromPhone, FairFromScreen, FairToPhone, FairToScreen } from './fair';
import type { Vec2 } from './math';
import type {
  HoleResultRow,
  LobbyPlayer,
  MatchPhase,
  MatchSettings,
  PlayerId,
  PlayerProfile,
  ScoreLine,
  WindState,
  EffectKind,
} from './models';

/** Version 3: Modi, Teams, Kosmetik, Emotes (Meilenstein 7). */
export const PROTOCOL_VERSION = 3;

export type ClientRole = 'display' | 'player' | 'spectator';

// ═════════════════════════ Relay-Ebene ═════════════════════════

export type RelayErrorCode =
  | 'BAD_VERSION'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'SPECTATORS_FULL'
  | 'VIEWERS_FULL'
  | 'SERVER_BUSY'
  | 'TOO_MANY_TRIES'
  | 'BAD_MESSAGE';

// ── Display -> Server ──

/** Raum anlegen. Mit `room` + `hostToken` holt sich ein neu geladenes Display seinen Raum zurück. */
export interface RelayCreate {
  t: 'relay.create';
  v: number;
  room?: string;
  hostToken?: string;
}

/** Spiel-Nachricht an ein Handy, eine Gruppe oder alle. */
export interface RelayTo {
  t: 'relay.to';
  /** '*' = alle Handys (nicht die Fernsicht), 'viewers' = alle Fernsicht-Bildschirme. */
  to: PlayerId | '*' | 'players' | 'spectators' | 'viewers';
  m: DisplayToController | DisplayToViewer;
}

export interface RelayKick {
  t: 'relay.kick';
  id: PlayerId;
  reason: string;
}

/** Läuft ein Match, lässt der Server Neue nur noch als Zuschauer herein. */
export interface RelayLock {
  t: 'relay.lock';
  locked: boolean;
}

/**
 * Rolle eines Handys ändern: Zuschauer rücken in der Lobby auf freie Spielerplätze nach.
 * Der Server lehnt stillschweigend ab, wenn dadurch mehr als 8 Spieler entstünden.
 */
export interface RelayRole {
  t: 'relay.role';
  id: PlayerId;
  role: 'player' | 'spectator';
}

// ── Handy -> Server ──

/**
 * Beitreten. Mit `token` (aus localStorage) kehrt ein Spieler innerhalb von 60 s in seinen Golfer zurück.
 * Wer als Spieler kommt, während ein Match läuft oder alle 8 Plätze belegt sind, wird Zuschauer.
 */
export interface RelayJoin {
  t: 'relay.join';
  v: number;
  room: string;
  /** viewer = Fernsicht: ein Bildschirm zu Hause, der das Bild des Displays zeigt (kein Golfer). */
  role: 'player' | 'spectator' | 'viewer';
  token?: string;
}

export interface RelayLeave {
  t: 'relay.leave';
}

// ── Beide Richtungen: WebRTC-Signaling (optionales Upgrade auf DataChannel) ──

export interface RelaySignal {
  t: 'relay.signal';
  /** Vom Display: Ziel-Handy. Vom Handy: leer (geht immer ans Display). */
  to?: PlayerId;
  /** Vom Server ergänzt: Absender. */
  from?: PlayerId;
  data: { sdp?: { type: 'offer' | 'answer'; sdp: string }; ice?: unknown };
}

// ── Server -> Display ──

export interface RelayCreated {
  t: 'relay.created';
  room: string;
  hostToken: string;
  /**
   * IPv4-Adressen des Servers im lokalen Netz. Läuft das Display unter "localhost",
   * baut es daraus den Beitritts-Link für den QR-Code.
   */
  lanAddresses: string[];
  /** STUN/TURN-Server für WebRTC (online: mit zeitlich begrenztem TURN-Zugang). Leer im Heimnetz. */
  ice?: IceServer[];
}

/** Wie RTCIceServer, ohne DOM-Typen. */
export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface RelayClientJoined {
  t: 'relay.clientJoined';
  id: PlayerId;
  role: 'player' | 'spectator' | 'viewer';
  /** true = bekannter Token, Spieler übernimmt seinen bisherigen Golfer. */
  reconnected: boolean;
}

export interface RelayClientLeft {
  t: 'relay.clientLeft';
  id: PlayerId;
  /**
   * disconnect: Verbindung weg, Reconnect-Fenster läuft (Golfer bleibt stehen).
   * expired:    Fenster abgelaufen, Platz ist frei.
   * leave/kicked: sofort frei.
   */
  reason: 'disconnect' | 'expired' | 'leave' | 'kicked';
}

/** Spiel-Nachricht eines Handys, vom Server mit Absender versehen. */
export interface RelayFrom {
  t: 'relay.from';
  from: PlayerId;
  m: ControllerToDisplay | ViewerToDisplay;
}

// ── Server -> Handy ──

export interface RelayJoined {
  t: 'relay.joined';
  id: PlayerId;
  /** Im localStorage ablegen – Schlüssel für den Reconnect. */
  token: string;
  role: 'player' | 'spectator' | 'viewer';
  room: string;
  /** STUN/TURN-Server für WebRTC, siehe RelayCreated.ice. */
  ice?: IceServer[];
}

export interface RelayError {
  t: 'relay.error';
  code: RelayErrorCode;
  message: string;
}

/**
 * Display getrennt/wieder da – das Handy zeigt einen Hinweis.
 * Nach `connected: true` schickt das Handy erneut `hello` (ein neu geladenes Display kennt es nicht mehr).
 */
export interface RelayHost {
  t: 'relay.host';
  connected: boolean;
}

export interface RelayClosed {
  t: 'relay.closed';
  reason: 'hostLeft' | 'kicked' | 'idle';
  message?: string;
}

export type DisplayToServer = RelayCreate | RelayTo | RelayKick | RelayLock | RelayRole | RelaySignal;
export type ServerToDisplay = RelayCreated | RelayClientJoined | RelayClientLeft | RelayFrom | RelaySignal | RelayError;
export type ControllerToServer = RelayJoin | RelayLeave | RelaySignal | ControllerToDisplay;
export type ServerToController = RelayJoined | RelayError | RelayHost | RelayClosed | RelaySignal | DisplayToController;
export type ServerToViewer = RelayJoined | RelayError | RelayHost | RelayClosed | RelaySignal | DisplayToViewer;

// ═════════════════════════ Fernsicht: Display <-> Bildschirm zu Hause ═════════════════════════
//
// Das Display schickt sein Bild (Canvas) samt Ton als WebRTC-Video. Signaling läuft über relay.signal;
// das Display bietet an. Dazu kommt `view` mit der Kachel-Aufteilung, damit der Zuschauer auf die Kachel
// "seines" Spielers zoomen kann (die Anzeigen am Rand – Punkte, Items – sind HTML und nicht im Video).

/** Fernsicht -> Display: "Bitte Bild schicken" (nach dem Beitritt und wenn das Display neu verbunden ist). */
export interface MsgWatch {
  t: 'watch';
}

export type ViewerToDisplay = MsgWatch | FairFromScreen;

/** Kachel im Bild des Displays (Anteile 0..1, Ursprung oben links). */
export interface ViewTile {
  /** Spieler dieser Kachel; null = Übersicht oder Vorschau (das ganze Bild). */
  id: PlayerId | null;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Display -> Fernsicht, bei jeder Änderung und jede Sekunde. */
export interface MsgView {
  t: 'view';
  phase: MatchPhase;
  /** Kurze Zeile wie "Loch 2/3 · Par 4 · 3:12". */
  label: string;
  players: { id: PlayerId; name: string; hex: string; points: number }[];
  tiles: ViewTile[];
}

export type DisplayToViewer = MsgView | FairToScreen;

// ═════════════════════════ Spiel-Ebene: Handy -> Display ═════════════════════════

export type ButtonId =
  | 'jump'
  | 'dive'
  | 'club' // Nahkampf
  | 'item' // gewähltes Item einsetzen
  | 'interact' // Kontext-Button "E"
  | 'shot' // Schlag-Button (halten = laden)
  | 'gas'
  | 'brake';

/** Gehaltene Buttons als Bitmaske in `in.h` (Absicherung, falls ein `btn`-Event verloren geht). */
export const HELD = {
  shot: 1,
  gas: 2,
  brake: 4,
} as const;

/** Erste Nachricht nach `relay.joined` (auch nach Reconnect). */
export interface MsgHello {
  t: 'hello';
  profile: PlayerProfile;
  caps: { vibrate: boolean; gyro: boolean };
}

export interface MsgProfile {
  t: 'profile';
  profile: PlayerProfile;
}

export interface MsgReady {
  t: 'ready';
  ready: boolean;
}

/** Nur VIP: Lobby-Einstellungen ändern. */
export interface MsgSettings {
  t: 'settings';
  patch: Partial<MatchSettings>;
}

/**
 * Nur VIP: Ablauf steuern.
 * start = Runde aus der Lobby starten · next = nach dem Loch weiter (bis Meilenstein 4: dasselbe Loch nochmal)
 * backToLobby = Runde beenden, zurück in die Lobby.
 */
export interface MsgVip {
  t: 'vip';
  action: 'openSettings' | 'start' | 'next' | 'backToLobby' | 'addBot' | 'removeBot';
}

/** Nur VIP: einen Spieler oder Zuschauer aus dem Raum entfernen. */
export interface MsgKick {
  t: 'kick';
  id: PlayerId;
}

/** Eingabe-Zustand, 30 Hz. */
export interface MsgInput {
  t: 'in';
  /** Laufende Nummer (Reihenfolge/Verlust-Erkennung bei WebRTC). */
  s: number;
  /** Joystick -1..1: x = rechts, y = vorwärts. Im Cart: Lenkung/unbenutzt. */
  mx: number;
  my: number;
  /** Aufsummierter Zieldreh-Winkel in rad (Daumen-Drag oder Gyro); das Display wertet die Differenz aus. */
  ay: number;
  /** Aufsummierte Neigung beim Zielen mit einem Item (Karte hoch/runter ziehen): Zielfernrohr bzw. Entfernung. */
  ap?: number;
  /** Bitmaske aus HELD. */
  h: number;
}

/** Button-Ereignis, sofort gesendet. d: 1 = gedrückt, 0 = losgelassen. */
export interface MsgButton {
  t: 'btn';
  b: ButtonId;
  d: 0 | 1;
}

/** Winkelstufe wählen (Index in balancing.shot.angles). */
export interface MsgAngle {
  t: 'angle';
  i: number;
}

/**
 * Item-Karte am Handy: Tippen = `use` · Halten = `aim` (Vorschau auf dem Display, seitlich ziehen zielt) und
 * Loslassen = `use` · nach oben ziehen und loslassen = `drop` · nach unten ziehen = `cancel`.
 * `select` wählt nur (Tastatur-Logik, ältere Handys).
 */
export interface MsgItem {
  t: 'item';
  a: 'select' | 'use' | 'drop' | 'aim' | 'cancel';
  slot: number;
}

export interface MsgEmote {
  t: 'emote';
  id: string;
}

/** Team wählen (Lobby, Modus Teams). Der VIP kann mit `shuffle` alle neu verteilen. */
export interface MsgTeam {
  t: 'team';
  team?: number;
  shuffle?: boolean;
}

/** Antwort auf `ping` (Latenzmessung pro Handy fürs Debug-Overlay). */
export interface MsgPong {
  t: 'pong';
  ts: number;
}

export type ControllerToDisplay =
  | MsgHello
  | MsgProfile
  | MsgReady
  | MsgSettings
  | MsgVip
  | MsgKick
  | MsgInput
  | MsgButton
  | MsgAngle
  | MsgItem
  | MsgEmote
  | MsgTeam
  | MsgPong
  | FairFromPhone;

// ═════════════════════════ Spiel-Ebene: Display -> Handy ═════════════════════════

/** Welchen Bildschirm das Handy zeigt. */
export type ControllerMode =
  | 'run' // Joystick + Aktions-Buttons
  | 'shot' // Schlag-Modus: Schlag-Button, Power, Winkel, Minikarte
  | 'cartDriver'
  | 'cartPassenger'
  | 'stunned'
  | 'respawn'
  | 'spectate'; // eingelocht oder Zuschauer

export type InteractKind = 'cartEnter' | 'cartExit';

export interface LobbyState {
  players: LobbyPlayer[];
  settings: MatchSettings;
  vipId: PlayerId | null;
  canStart: boolean;
}

export interface MsgWelcome {
  t: 'welcome';
  id: PlayerId;
  /** true = Reconnect in einen bestehenden Golfer. */
  resumed: boolean;
  phase: MatchPhase;
  lobby: LobbyState;
}

export interface MsgLobby {
  t: 'lobby';
  lobby: LobbyState;
}

export interface MsgPhase {
  t: 'phase';
  phase: MatchPhase;
  /** Restsekunden der Phase (Countdowns), sonst 0. */
  left: number;
  /** Vor dem Countdown läuft die Kurs-Vorschau (Kamerafahrt am Display); der VIP kann sie überspringen. */
  preview?: boolean;
}

/** Infos zum Loch, einmal beim Loch-Intro (und nach Reconnect). */
export interface MsgHole {
  t: 'hole';
  index: number;
  total: number;
  id: string;
  name: string;
  par: number;
  timeLimit: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Draufsicht als Data-URL; das Handy rendert kein 3D. */
  minimap: string;
  hole: Vec2;
  tee: Vec2;
  wind: WindState;
}

/** Persönlicher Zustand, 10 Hz und sofort bei Moduswechsel. */
export interface MsgYou {
  t: 'you';
  mode: ControllerMode;
  rank: number;
  score: number;
  strokes: number;
  /** Distanz Ball -> Loch in m. */
  dist: number;
  /** Rest-Stun in s (0 = keiner). */
  stun: number;
  /** Ladung 0..1.1 oder -1 (lädt nicht). */
  charge: number;
  angle: number;
  /** Item-Ids der 3 Slots. */
  items: (string | null)[];
  /** Verbleibende Ladungen je Slot (0 = leer). */
  charges: number[];
  slot: number;
  /** Beim Zielen mit einem Item: wen es gerade treffen würde (Namen), leer = niemand in Reichweite. */
  aimTargets: string[];
  interact: InteractKind | null;
  /** Position/Richtung für die Minikarte. */
  x: number;
  z: number;
  yaw: number;
  bx: number;
  bz: number;
  /** Ein fremder Sniper-Laser liegt auf dir. */
  laser: boolean;
  /** Zielfernrohr: Ladung 0..1, -1 = nicht im Anschlag. */
  scope: number;
  /** Beim Zielen: Mitte des Zielkreises bzw. Landepunkt (für die Minikarte), sonst null. */
  aimAt: Vec2 | null;
  /** Item-Roulette: Slot, der sich gerade dreht, -1 = keins. */
  roulette: number;
  /** Rest-Blendung in s (Handy wird weiss). */
  blind: number;
  /** Laufende Effekte mit Restzeit in s (für die Effekt-Chips am Handy). */
  effects: { kind: EffectKind; left: number }[];
  /** Phasen-Restzeit in s. */
  left: number;
}

/** Punktuelles Feedback: Vibration (oder Blinken auf iOS). */
export interface MsgFeedback {
  t: 'fx';
  k: 'hit' | 'stun' | 'holeIn' | 'pickup' | 'respawn' | 'checkpoint' | 'shot' | 'lipOut' | 'countdown' | 'warn' | 'boom';
}

/** Eine Zeile der Rangliste; die Reihenfolge der Zeilen ist die Platzierung. */
export interface RankingRow {
  id: PlayerId;
  name: string;
  color: number;
  score: number;
  holed: boolean;
  strokes: number;
  /** Distanz Ball -> Loch in m (0, wenn eingelocht). */
  dist: number;
  /** Sekunden bis zum Einlochen oder null. */
  time: number | null;
  /** Team im Modus Teams, sonst null. */
  team: number | null;
}

/** Punktestand eines Teams (Modus Teams). */
export interface TeamRow {
  team: number;
  score: number;
}

/** Rangliste, 2 Hz (für Zuschauer und Info-Leiste). */
export interface MsgRanking {
  t: 'ranking';
  rows: RankingRow[];
  /** Nur im Modus Teams, nach Punkten sortiert. */
  teams?: TeamRow[];
}

export interface MsgHoleResult {
  t: 'holeResult';
  rows: HoleResultRow[];
  /** Eigener Breakdown (fehlt bei Zuschauern). */
  you?: ScoreLine[];
}

export interface MsgMatchResult {
  t: 'matchResult';
  rows: RankingRow[];
  winners: PlayerId[];
  teams?: TeamRow[];
  /** Siegerteam(s) im Modus Teams. */
  winnerTeams?: number[];
}

/** Ein Emote (von einem Spieler oder Zuschauer) – Zuschauer sehen es auf ihrer Rangliste. */
export interface MsgEmoteShown {
  t: 'emote';
  from: PlayerId;
  name: string;
  id: string;
}

export interface MsgNotice {
  t: 'notice';
  kind: 'info' | 'warn';
  text: string;
}

/** Latenzmessung: Handy antwortet sofort mit `pong` und demselben `ts`. */
export interface MsgPing {
  t: 'ping';
  ts: number;
}

export type DisplayToController =
  | MsgWelcome
  | MsgLobby
  | MsgPhase
  | MsgHole
  | MsgYou
  | MsgFeedback
  | MsgRanking
  | MsgHoleResult
  | MsgMatchResult
  | MsgNotice
  | MsgEmoteShown
  | MsgPing
  | FairToPhone;

export function isRelayMessage(t: string): boolean {
  return t.startsWith('relay.');
}

// ───────────────────────── WebRTC-Upgrade ─────────────────────────
//
// Das Handy bietet nach dem Beitritt einen DataChannel an (Signaling über `relay.signal`), das Display nimmt
// an. Über den Kanal laufen nur die häufigen Zustands-Nachrichten – ungeordnet und ohne Neuübertragung: Ein
// verlorenes Paket ersetzt das nächste, und keins kann die folgenden aufhalten (die Eingabe trägt eine
// laufende Nummer, überholte verwirft das Display). Ein Herzschlag in beide Richtungen meldet mit, ob man die
// Gegenseite hört; benutzt wird der Kanal nur, solange beide Richtungen tragen. Alles andere (Lobby, Phasen, Ergebnisse) bleibt auf dem WebSocket,
// damit es zuverlässig und in Reihenfolge ankommt. Kommt keine Verbindung zustande, bleibt alles beim WebSocket.

export const RTC_CHANNEL = 'krawall-fast';
export const RTC_CHANNEL_OPTIONS = { ordered: false, maxRetransmits: 0 } as const;
/** So lange darf der Aufbau dauern, sonst bleibt es beim WebSocket. */
export const RTC_TIMEOUT_MS = 8000;
/** Handy -> Display über den Kanal. */
export const RTC_UP: ReadonlySet<string> = new Set(['in', 'pong', 'f.in']);
/** Display -> Handy über den Kanal. */
export const RTC_DOWN: ReadonlySet<string> = new Set(['you', 'ping', 'f.pad']);

/** Herzschlag über den Kanal (beide Richtungen, nur intern): so oft senden … */
export const RTC_HEARTBEAT_MS = 500;
/** … und nur benutzen, solange zuletzt innerhalb dieser Zeit etwas von der Gegenseite kam. */
export const RTC_STALE_MS = 1500;
/** Herzschlag: `ok` = "ich höre dich". */
export const RTC_HEARTBEAT_OK = '{"t":"rtc.hb","ok":1}';
export const RTC_HEARTBEAT_DEAF = '{"t":"rtc.hb","ok":0}';

/** Verbindungsweg eines Handys, für die Anzeige. */
export type Transport = 'ws' | 'webrtc';
