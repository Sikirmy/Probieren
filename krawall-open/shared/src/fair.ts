// Wobble Fair: Spieler, Minispiele und Nachrichten zwischen Handy, Hauptbildschirm und weiteren Bildschirmen.
//
// Ein Bildschirm (Host) berechnet alles. Weitere Bildschirme – zum Beispiel bei Freunden zu Hause – bekommen
// 20-mal pro Sekunde den Zustand (`f.snap`) und zeichnen das Spiel selbst. Handys gehören zu einem Bildschirm.

import type { PlayerId } from './models';

export const FAIR_TITLE = 'Wobble Fair';
/** So viele Leute teilen sich höchstens einen Bildschirm (und damit höchstens vier Kacheln). */
export const FAIR_PER_SCREEN = 4;
export const FAIR_ROUNDS = [3, 5, 8] as const;
/** Punkte nach Platz. */
export const FAIR_POINTS = [10, 8, 6, 5, 4, 3, 2, 1] as const;
export const FAIR_SNAP_RATE = 20;

export type FairSymbol = 'stern' | 'tropfen' | 'blitz' | 'herz' | 'mond' | 'krone' | 'klee' | 'fisch';

/** Jede Farbe hat ein eigenes Symbol, damit man sich auch ohne Farbsehen erkennt. */
export const FAIR_COLORS: readonly { name: string; hex: string; symbol: FairSymbol }[] = [
  { name: 'Stern', hex: '#e5402f', symbol: 'stern' },
  { name: 'Tropfen', hex: '#2b78d8', symbol: 'tropfen' },
  { name: 'Blitz', hex: '#f7a90f', symbol: 'blitz' },
  { name: 'Herz', hex: '#8d49c4', symbol: 'herz' },
  { name: 'Mond', hex: '#0fa3a3', symbol: 'mond' },
  { name: 'Krone', hex: '#f2649b', symbol: 'krone' },
  { name: 'Klee', hex: '#3f9b3c', symbol: 'klee' },
  { name: 'Fisch', hex: '#4a4f77', symbol: 'fisch' },
];

/** Symbole als SVG-Pfade (24 × 24). */
export const FAIR_SVG: Record<FairSymbol, string> = {
  stern: 'M12 1l3.2 7 7.6.8-5.7 5.1 1.6 7.5L12 17.6l-6.7 3.8 1.6-7.5L1.2 8.8l7.6-.8z',
  tropfen: 'M12 1c4 6 7 9 7 13a7 7 0 0 1-14 0c0-4 3-7 7-13z',
  blitz: 'M14 1L4 14h6l-2 9 11-14h-6z',
  herz: 'M12 22C4 15 1 11 1 7a6 6 0 0 1 11-3 6 6 0 0 1 11 3c0 4-3 8-11 15z',
  mond: 'M17.500 2.500A11 11 0 1 0 17.500 21.500 9.500 9.500 0 0 1 17.500 2.500z',
  krone: 'M1 5l6 6 5-9 5 9 6-6-2 16H3z',
  klee: 'M3.3 7.2a4.7 4.7 0 1 0 9.4 0a4.7 4.7 0 1 0-9.4 0zM11.3 7.2a4.7 4.7 0 1 0 9.4 0a4.7 4.7 0 1 0-9.4 0zM3.3 15.2a4.7 4.7 0 1 0 9.4 0a4.7 4.7 0 1 0-9.4 0zM11.3 15.2a4.7 4.7 0 1 0 9.4 0a4.7 4.7 0 1 0-9.4 0zM11 11l1.500 11.500h3L13.200 11z',
  fisch: 'M1 12c3-6 11-7 15-2l6-5v14l-6-5C12 19 4 18 1 12z',
};

export type PersonId = 'lotte' | 'bruno' | 'kofi' | 'gerda';
export const FAIR_PEOPLE: readonly { id: PersonId; name: string }[] = [
  { id: 'lotte', name: 'Lotte' },
  { id: 'bruno', name: 'Bruno' },
  { id: 'kofi', name: 'Kofi' },
  { id: 'gerda', name: 'Oma Gerda' },
];

export const FAIR_BOT_NAMES = ['Schorsch', 'Uschi', 'Ferdi', 'Traudl', 'Poldi', 'Resi', 'Xaver'];

export type GameId = 'sumo' | 'tennis' | 'tomaten' | 'rennen' | 'duell' | 'kellner' | 'torten' | 'dach' | 'ball' | 'kartoffel' | 'golf';
/** Minispiele, die Wobble Fair selbst rechnet; Golf läuft auf seiner eigenen Seite. */
export type MiniId = Exclude<GameId, 'golf'>;

export interface GameInfo {
  id: GameId;
  name: string;
  /** Worum es geht, in einem Satz. */
  goal: string;
  /** Bedienung am Handy: mit Bewegung und zum Tippen. */
  how: string;
  howTouch: string;
  /** Hintergrundfarbe für Karten und Tafeln. */
  tint: string;
}

export const FAIR_GAMES: readonly GameInfo[] = [
  {
    id: 'sumo',
    name: 'Bauch-Sumo',
    goal: 'Schubs die anderen mit dem Bauch von der Scheibe. Sie wird immer kleiner, und ab Durchgang 2 kommt Ärger dazu!',
    how: 'Laufen mit dem Daumen. „Bauchstoss“ halten lädt auf, oder Handy nach vorn stossen. Im letzten Moment stemmen: Konter!',
    howTouch: 'Laufen links. „Bauchstoss“ halten lädt auf, loslassen rempelt. Im letzten Moment stemmen: Konter!',
    tint: '#e5402f',
  },
  {
    id: 'tennis',
    name: 'Pfannen-Tennis',
    goal: 'Tennis mit Bratpfannen. Spiel den Ball durch die Zutat über dem Netz! Wer zuerst 5 Punkte hat, gewinnt.',
    how: 'Handy schwingen, wenn der Ball kommt; nach links oder rechts lenkt ihn. Laufen geht von selbst.',
    howTouch: 'Links laufen, rechts wischen: Die Richtung lenkt den Ball, nach unten wischen gibt einen Stoppball.',
    tint: '#168f93',
  },
  {
    id: 'tomaten',
    name: 'Tomaten-Kommando',
    goal: 'Zwei Teams im Marktviertel: Schaltet die anderen aus! Wer zuerst 4 Runden hat, gewinnt.',
    how: 'Links laufen, rechts wischen zielt, Handy neigen zielt fein. Geschossen wird von selbst! „Zoom“ halten für die Ferne.',
    howTouch: 'Links laufen, rechts wischen zum Zielen. Geschossen wird von selbst! „Zoom“ halten und ziehen für die Ferne.',
    tint: '#4fa347',
  },
  {
    id: 'rennen',
    name: 'Karacho-Karts',
    goal: 'Drei Runden um die Insel. Lange Drifts geben Schub: erst blau, dann orange, dann pink.',
    how: 'Handy quer wie ein Lenkrad drehen. „Driften“ in der Kurve halten, das Kart rutscht von selbst mit.',
    howTouch: 'Links lenken. „Driften“ in der Kurve halten, das Kart rutscht von selbst mit. In der Luft: Kunststück!',
    tint: '#f7a90f',
  },
  {
    id: 'duell',
    name: 'Duell um zwölf',
    goal: 'Warte auf „ZIEHT!“. Wer am schnellsten zieht, spritzt die anderen nass. Zu früh ist raus.',
    how: 'Handy nach unten halten und beim Signal hochreissen.',
    howTouch: 'Beim Signal auf den grossen Knopf tippen.',
    tint: '#b9704a',
  },
  {
    id: 'kellner',
    name: 'Kellner-Chaos',
    goal: 'Hol Teller an der Theke und bring sie zu den Tischen mit Klingel. Je höher der Stapel, desto wackeliger.',
    how: 'Laufen mit dem Daumen. Das Handy ist dein Tablett: Neig es gegen das Kippen. „Dash“ drängt andere weg.',
    howTouch: 'Laufen mit dem Daumen, und zwar sachte: Wer reisst, verliert Teller. „Dash“ drängt andere weg.',
    tint: '#70407f',
  },
  {
    id: 'torten',
    name: 'Tortenschlacht',
    goal: 'Zwei Teams, ein Buffet: Drei Treffer, und der andere steckt in der Sahne. Wer zuerst 8 schafft, gewinnt.',
    how: 'Handy schwingen wirft flach. „Werfen“ kurz tippen wirft im Bogen über die Deckung. „Fangen“ im letzten Moment: goldene Torte!',
    howTouch: '„Werfen“ halten wirft flach und schnell, kurz tippen im Bogen über die Deckung. „Fangen“ im letzten Moment: goldene Torte!',
    tint: '#e0709a',
  },
  {
    id: 'dach',
    name: 'Dach-Rennen',
    goal: 'Über die Dächer der Altstadt zum Ziel! Spring über die Gassen, weich den Würsten aus und schubs die anderen.',
    how: 'Laufen mit dem Daumen, „Sprung“ an der Kante. „Dash“ oder Handy nach vorn stossen schubst andere vom Dach.',
    howTouch: 'Laufen mit dem Daumen, „Sprung“ an der Kante. „Dash“ schubst andere vom Dach.',
    tint: '#cf6240',
  },
  {
    id: 'ball',
    name: 'Riesenball',
    goal: 'Schieb den riesigen Ball ins andere Tor! Zuerst 5 Tore gewinnt. Am Ende rollt noch ein zweiter Ball herein.',
    how: 'Laufen mit dem Daumen. „Dash“ oder Handy nach vorn stossen haut den Ball weg. Vorsicht, ein schneller Ball walzt dich platt!',
    howTouch: 'Laufen mit dem Daumen. „Dash“ haut den Ball weg. Vorsicht, ein schneller Ball walzt dich platt!',
    tint: '#3d8fd1',
  },
  {
    id: 'kartoffel',
    name: 'Heisse Kartoffel',
    goal: 'Hast du die Kartoffel, berühr schnell jemanden, bevor sie platzt! Der Pfannenrand wird immer heisser.',
    how: 'Laufen mit dem Daumen, „Dash“ oder Handy nach vorn stossen für einen Satz. Geplatzt? Roll vom Rand aus Knödel hinein!',
    howTouch: 'Laufen mit dem Daumen, „Dash“ für einen Satz. Geplatzt? Roll vom Rand aus Knödel hinein!',
    tint: '#b8632e',
  },
  {
    id: 'golf',
    name: 'Ein Loch Golf',
    goal: 'Alle schlagen gleichzeitig ab, ein Loch, alle Items. Wer schnell und mit wenig Schlägen einlocht, gewinnt.',
    how: 'Am Ball „Schlagen“ drücken, ziehen und loslassen. Neigen zielt fein. Unterwegs Pakete einsammeln!',
    howTouch: 'Am Ball „Schlagen“ drücken, ziehen und loslassen. Unterwegs Pakete einsammeln und die anderen ärgern!',
    tint: '#3f8f4a',
  },
];

export function gameInfo(id: GameId): GameInfo {
  return FAIR_GAMES.find((g) => g.id === id)!;
}

// ── Zustand der Runde ──

export type FairPhase = 'lobby' | 'wahl' | 'intro' | 'count' | 'play' | 'ende' | 'result' | 'final';

export interface FairPlayer {
  id: PlayerId;
  name: string;
  color: number;
  person: PersonId;
  bot: boolean;
  /** Getrenntes Handy: Ein Bot spielt weiter, bis es zurück ist. */
  away: boolean;
  /** Zu welchem Bildschirm das Handy gehört: 'host' oder die Id eines weiteren Bildschirms. */
  screen: string;
  points: number;
  wins: number;
  /** Joker noch da (einmal pro Turnier: verdoppelt die Punkte eines Spiels). */
  joker: boolean;
}

/** Wer das nächste Spiel bestimmt. */
export type ChoiceMode = 'stimmen' | 'rad' | 'letzter';

export interface FairPrize {
  id: PlayerId;
  text: string;
}

export interface FairResult {
  /** Plätze: gleichauf = dieselbe Gruppe. */
  ranks: PlayerId[][];
  gained: Record<PlayerId, number>;
  jokers: PlayerId[];
  prizes: FairPrize[];
}

export interface FairState {
  room: string;
  phase: FairPhase;
  /** Sekunden bis zum Ende der Phase (0 = unbegrenzt). */
  left: number;
  round: number;
  rounds: number;
  bots: boolean;
  /** Einzelspiel statt Turnier. */
  single: boolean;
  vip: PlayerId | null;
  players: FairPlayer[];
  choice: ChoiceMode;
  /** Zur Wahl stehende Spiele; beim Glücksrad steht der Gewinner schon in `game`. */
  options: GameId[];
  votes: Record<PlayerId, GameId>;
  chooser: PlayerId | null;
  game: GameId | null;
  ready: PlayerId[];
  result: FairResult | null;
  /** Zustand des laufenden Minispiels (Form je nach Spiel). */
  g: unknown;
}

// ── Eingaben ──

/** Gehaltene Knöpfe in `f.in`. */
export const FAIR_HELD = { a: 1, b: 2, left: 4, right: 8, sensor: 16, c: 32 } as const;

export type FairEventKind = 'a' | 'b' | 'c' | 'swing' | 'shake' | 'draw' | 'item' | 'dash' | 'weapon';

export interface FairInputMsg {
  t: 'f.in';
  s: number;
  /** Daumen-Stick oder Lenkung -1..1 (x rechts, y nach vorn). */
  mx: number;
  my: number;
  /** Aufsummiertes Zielen in rad (Wischen plus Bewegung). */
  ax: number;
  ay: number;
  /** Neigung des Handys -1..1 (Tablett). */
  tx: number;
  ty: number;
  h: number;
}

export interface FairEventMsg {
  t: 'f.ev';
  e: FairEventKind;
  /** Schwung: Richtung -1..1 (rechts positiv) und Kraft 0..1. Duell: `v` = Reaktionszeit in s. */
  x?: number;
  v?: number;
  /** Wischen: hoch 1, runter -1. */
  y?: number;
}

export interface FairProfile {
  name: string;
  person: PersonId;
  color: number;
}

export type FairCommand = 'start' | 'single' | 'rounds' | 'bots' | 'next' | 'lobby';

export type FairFromPhone =
  | { t: 'f.hello'; profile: FairProfile; screen: string }
  | { t: 'f.prof'; profile: FairProfile }
  | FairInputMsg
  | FairEventMsg
  | { t: 'f.cmd'; c: FairCommand; v?: number | string | boolean }
  | { t: 'f.vote'; g: GameId }
  | { t: 'f.ready' }
  | { t: 'f.joker'; on: boolean };

/** Persönliche Anzeige am Handy während des Spiels. */
export interface FairPad {
  t: 'f.pad';
  /** Grosse Zeile, z. B. "3 : 2". */
  big?: string;
  /** Kleine Zeile darunter. */
  small?: string;
  /** Beschriftung bzw. Füllstand der Knöpfe (0..1). */
  a?: number;
  b?: number;
  item?: string | null;
  /** Leben, Munition, Teller … als Punkte. */
  pips?: number;
  pipsMax?: number;
  /** Tomaten-Kommando: Waffe (0..2), Dash-Vorrat (0..1), Zoom möglich. */
  weapon?: number;
  dash?: number;
  zoom?: boolean;
  /** Was der Hauptknopf gerade bedeutet (je nach Spiel); steht als `data-mode` an der Bedienfläche. */
  mode?: string;
  /** Ausser Gefecht. */
  off?: boolean;
}

export interface FairToPhoneState {
  t: 'f.state';
  you: PlayerId;
  s: Omit<FairState, 'g'>;
  joker: boolean;
  /** Der Bildschirm ist schon mit vier Leuten besetzt. */
  full?: boolean;
}

export type FairToPhone =
  | FairToPhoneState
  | FairPad
  | { t: 'f.fx'; k: string; v?: number };

/** Ereignis eines Spiels für Ton und Effekte. */
export interface FairFx {
  k: string;
  x?: number;
  y?: number;
  z?: number;
  id?: PlayerId;
  v?: number;
}

export interface FairSnap {
  t: 'f.snap';
  /** Zeit des Hosts in s. */
  at: number;
  s: FairState;
  fx: FairFx[];
}

export type FairToScreen = FairSnap;
export type FairFromScreen = { t: 'f.screen' };
