// Spielregeln aus den Lobby-Einstellungen: Welcher Modus schaltet was ein?
// Reine Funktion – das Display wendet die Regeln an, die Handys zeigen sie an.

import type { Balancing } from './balancing';
import { ITEMS } from './items';
import type { GameMode, MatchSettings } from './models';

export interface ModeInfo {
  id: GameMode;
  name: string;
  icon: string;
  short: string;
}

/** Die vier Modi in der Reihenfolge der Auswahl. */
export const GAME_MODES: readonly ModeInfo[] = [
  { id: 'ffa', name: 'Jeder gegen jeden', icon: '⚔️', short: 'Alle Items, Nahkampf an' },
  { id: 'teams', name: 'Teams', icon: '🤝', short: 'Jeder Einlocher punktet fürs Team' },
  { id: 'pure', name: 'Pure Golf', icon: '⛳', short: 'Keine Kampf-Items, kein Nahkampf' },
  { id: 'custom', name: 'Eigene Regeln', icon: '🛠️', short: 'Items, Zeiten und Nahkampf selbst wählen' },
];

export interface TeamInfo {
  id: number;
  name: string;
  hex: string;
}

/** Bis zu vier Teams. Die Farben weichen bewusst von den Spielerfarben ab (Ring statt Fläche). */
export const TEAMS: readonly TeamInfo[] = [
  { id: 0, name: 'Team Feuer', hex: '#ff3d3d' },
  { id: 1, name: 'Team Wasser', hex: '#2f7bff' },
  { id: 2, name: 'Team Blitz', hex: '#ffcc00' },
  { id: 3, name: 'Team Wiese', hex: '#25c45a' },
];

/** Wählbare Faktoren für die Zeitlimits im Modus "Eigene Regeln". */
export const TIME_SCALES = [0.5, 0.75, 1, 1.5, 2] as const;
/** Wählbare Respawn-Zeiten der Item-Koffer (s). */
export const ITEM_RESPAWNS = [5, 10, 20, 40] as const;

export interface MatchRules {
  mode: GameMode;
  melee: boolean;
  /** Ids der Items, die aus Koffern kommen. */
  items: string[];
  wind: boolean;
  itemRespawn: number;
  /** Zeitlimit eines Lochs (s); `override` = Wert aus der Loch-Datei. */
  timeLimit: (par: number, override?: number) => number;
  finishCountdown: number;
  overtime: number;
  /** 0 = keine Teams. */
  teams: number;
  friendlyFire: boolean;
}

/** Was im gewählten Modus gilt. */
export function rulesFor(settings: MatchSettings, bal: Balancing): MatchRules {
  const mode = settings.mode;
  const custom = mode === 'custom';
  const pure = mode === 'pure';
  const scale = custom && Number.isFinite(settings.timeScale) ? Math.max(0.25, Math.min(3, settings.timeScale)) : 1;
  const items = ITEMS.filter((item) => {
    if (pure) return !item.combat;
    if (custom) return settings.items[item.id] !== false;
    return true;
  }).map((item) => item.id);
  return {
    mode,
    melee: pure ? false : custom ? settings.melee : true,
    items,
    wind: settings.wind,
    itemRespawn: custom ? settings.itemRespawn : bal.items.respawnTime,
    timeLimit: (par, override) => Math.round((override ?? bal.match.timeLimitByPar[String(par)] ?? 240) * scale),
    finishCountdown: Math.round(bal.match.finishCountdown * scale),
    overtime: Math.round(bal.match.overtime * scale),
    teams: mode === 'teams' ? settings.teamCount : 0,
    friendlyFire: mode === 'teams' && settings.friendlyFire,
  };
}

/** Kurzbeschreibung der Einstellungen für Lobby und Handy. */
export function describeSettings(settings: MatchSettings, bal: Balancing): string[] {
  const rules = rulesFor(settings, bal);
  const mode = GAME_MODES.find((m) => m.id === settings.mode) ?? GAME_MODES[0];
  const parts = [`${mode.icon} ${mode.name}`, `${settings.holes} Löcher`];
  if (rules.teams > 0) parts.push(`${rules.teams} Teams${rules.friendlyFire ? ' · Eigenbeschuss an' : ''}`);
  if (settings.mode === 'custom') {
    parts.push(`${rules.items.length} von ${ITEMS.length} Items`);
    if (!rules.melee) parts.push('kein Nahkampf');
    if (settings.timeScale !== 1) parts.push(`Zeit ×${String(settings.timeScale).replace('.', ',')}`);
    if (rules.itemRespawn !== bal.items.respawnTime) parts.push(`Koffer alle ${rules.itemRespawn} s`);
  }
  parts.push(settings.wind ? 'Wind an' : 'kein Wind');
  if (settings.camera === 'overview') parts.push('Übersichtskamera');
  return parts;
}
