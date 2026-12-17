// Feste Konstanten des Spiels. Alles, was getunt wird, steht in data/balancing.json.

export const GAME_TITLE = 'Krawall Open';
export const GAME_TAGLINE = 'Alle schlagen gleichzeitig. Wer zuerst einlocht, gewinnt.';

export const MAX_PLAYERS = 8;
/** Zuschauer per Handy (sehen Rangliste, senden Emotes). */
export const MAX_SPECTATORS = 16;
/** Fernsicht-Bildschirme pro Raum: Jeder bekommt ein eigenes Video vom Display (Upload beim Gastgeber). */
export const MAX_VIEWERS = 6;
export const ROOM_CODE_LENGTH = 4;
/** Ohne leicht verwechselbare Buchstaben (I, O) – der Code wird vom TV abgelesen. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
/** So lange bleibt der Platz eines getrennten Handys reserviert. */
export const RECONNECT_GRACE_MS = 60_000;
/** So lange bleibt ein Raum offen, wenn das Display weg ist (Neuladen, WLAN-Aussetzer). */
export const HOST_RECONNECT_GRACE_MS = 120_000;

/** Simulation (Display) läuft mit festem Zeitschritt. */
export const SIM_TICK_RATE = 60;
/** Handy sendet Joystick/Zielrichtung als Zustand mit dieser Rate. */
export const INPUT_SEND_RATE = 30;
/** Display sendet den persönlichen Zustand ans Handy mit dieser Rate. */
export const PERSONAL_STATE_RATE = 10;

export const ITEM_SLOTS = 3;

/** Standard-Ports für die lokale Entwicklung. */
export const DEV_PORTS = {
  display: 5173,
  controller: 5174,
  server: 8787,
} as const;

export const WS_PATH = '/ws';
export const CONTROLLER_PATH = '/play';

export interface PlayerColor {
  id: number;
  name: string;
  hex: string;
}

/** Acht klar unterscheidbare Spielerfarben (kein Rasengrün – der Platz ist schon grün). */
export const PLAYER_COLORS: readonly PlayerColor[] = [
  { id: 0, name: 'Tomate', hex: '#ff4b4b' },
  { id: 1, name: 'Enzian', hex: '#3b8cff' },
  { id: 2, name: 'Zitrone', hex: '#ffd53b' },
  { id: 3, name: 'Mandarine', hex: '#ff8a1f' },
  { id: 4, name: 'Flieder', hex: '#a35bff' },
  { id: 5, name: 'Himbeere', hex: '#ff5fb7' },
  { id: 6, name: 'Türkis', hex: '#19d3c5' },
  { id: 7, name: 'Schneeweiss', hex: '#f4f4f4' },
];

export interface CharacterDef {
  id: string;
  name: string;
  /** Platzhalter-Silhouette aus Primitives; echte Modelle kommen später. */
  build: 'normal' | 'rund' | 'lang' | 'klein';
  hat: 'kappe' | 'bommel' | 'zylinder' | 'schirm';
}

/** Namen der Bots, in der Reihenfolge, in der sie dazukommen. */
export const BOT_NAMES: readonly string[] = [
  'Robo-Rudi',
  'Blech-Berta',
  'Akku-Achim',
  'Chip-Chantal',
  'Bolzen-Bodo',
  'Draht-Doris',
  'Zahnrad-Zoe',
  'Kabel-Kalle',
];

/** Wählbare Match-Längen. Gibt es weniger Löcher als gewünscht, wird der Kurs mehrmals gespielt. */
export const HOLE_COUNTS = [3, 6, 9, 18] as const;

/** Eigene Platzhalter-Charaktere (reine Kosmetik, keine Werte-Unterschiede). */
export const CHARACTERS: readonly CharacterDef[] = [
  { id: 'rita', name: 'Rasen-Rita', build: 'normal', hat: 'kappe' },
  { id: 'bernd', name: 'Bunker-Bernd', build: 'rund', hat: 'schirm' },
  { id: 'paula', name: 'Putt-Paula', build: 'klein', hat: 'bommel' },
  { id: 'dieter', name: 'Divot-Dieter', build: 'lang', hat: 'zylinder' },
  { id: 'tina', name: 'Tee-Tina', build: 'lang', hat: 'schirm' },
  { id: 'lothar', name: 'Loch-Lothar', build: 'rund', hat: 'kappe' },
  { id: 'fredi', name: 'Fairway-Fredi', build: 'klein', hat: 'zylinder' },
  { id: 'wanda', name: 'Wedge-Wanda', build: 'normal', hat: 'bommel' },
];
