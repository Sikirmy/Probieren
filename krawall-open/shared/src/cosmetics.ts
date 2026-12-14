// Kosmetik und Emotes: reine Optik, keine Werte-Unterschiede.
// Freigeschaltet wird über die eigene Statistik, die das Handy im localStorage führt (MVP ohne Account).

import { DEFAULT_COSMETICS } from './models';
import type { Cosmetics } from './models';

export type CosmeticSlot = keyof Cosmetics;

/** Zähler, die das Handy mitschreibt. */
export interface PlayerStats {
  matches: number;
  wins: number;
  holes: number;
  knockouts: number;
}

export const EMPTY_STATS: PlayerStats = { matches: 0, wins: 0, holes: 0, knockouts: 0 };

export const STAT_LABELS: Record<keyof PlayerStats, [string, string]> = {
  matches: ['Match gespielt', 'Matches gespielt'],
  wins: ['Sieg', 'Siege'],
  holes: ['Mal eingelocht', 'Mal eingelocht'],
  knockouts: ['Knockout', 'Knockouts'],
};

export interface CosmeticDef {
  id: string;
  name: string;
  icon: string;
  /** Fehlt es, ist das Teil von Anfang an frei. */
  unlock?: { stat: keyof PlayerStats; count: number };
}

export const COSMETIC_SLOTS: readonly { slot: CosmeticSlot; label: string }[] = [
  { slot: 'hat', label: 'Hut' },
  { slot: 'face', label: 'Gesicht' },
  { slot: 'outfit', label: 'Outfit' },
  { slot: 'clubSkin', label: 'Schläger' },
  { slot: 'ballTrail', label: 'Ball-Spur' },
];

export const COSMETICS: Record<CosmeticSlot, readonly CosmeticDef[]> = {
  hat: [
    { id: 'standard', name: 'Wie der Golfer', icon: '🧢' },
    { id: 'keiner', name: 'Ohne Hut', icon: '🙂' },
    { id: 'party', name: 'Partyhut', icon: '🎉' },
    { id: 'koch', name: 'Kochmütze', icon: '👨‍🍳' },
    { id: 'blume', name: 'Blumenkranz', icon: '🌼' },
    { id: 'propeller', name: 'Propellermütze', icon: '🚁', unlock: { stat: 'matches', count: 2 } },
    { id: 'cowboy', name: 'Cowboyhut', icon: '🤠', unlock: { stat: 'knockouts', count: 10 } },
    { id: 'hoerner', name: 'Hörnerhelm', icon: '🐂', unlock: { stat: 'holes', count: 10 } },
    { id: 'krone', name: 'Krone', icon: '👑', unlock: { stat: 'wins', count: 1 } },
  ],
  face: [
    { id: 'standard', name: 'Freundlich', icon: '🙂' },
    { id: 'sonnenbrille', name: 'Sonnenbrille', icon: '😎' },
    { id: 'schnauz', name: 'Schnauzbart', icon: '🥸' },
    { id: 'monokel', name: 'Monokel', icon: '🧐' },
    { id: 'clown', name: 'Clownsnase', icon: '🤡', unlock: { stat: 'matches', count: 1 } },
    { id: 'augenklappe', name: 'Augenklappe', icon: '🏴‍☠️', unlock: { stat: 'knockouts', count: 5 } },
  ],
  outfit: [
    { id: 'standard', name: 'Einfarbig', icon: '👕' },
    { id: 'streifen', name: 'Streifen', icon: '🦓' },
    { id: 'karo', name: 'Karo', icon: '🏁' },
    { id: 'tupfen', name: 'Tupfen', icon: '🐞' },
    { id: 'hawaii', name: 'Hawaii', icon: '🌺', unlock: { stat: 'holes', count: 5 } },
    { id: 'gold', name: 'Goldanzug', icon: '🥇', unlock: { stat: 'wins', count: 3 } },
  ],
  clubSkin: [
    { id: 'standard', name: 'Eisen', icon: '🏌️' },
    { id: 'baguette', name: 'Baguette', icon: '🥖' },
    { id: 'pfanne', name: 'Bratpfanne', icon: '🍳' },
    { id: 'zuckerstange', name: 'Zuckerstange', icon: '🍭' },
    { id: 'fisch', name: 'Gummifisch', icon: '🐟', unlock: { stat: 'matches', count: 1 } },
    { id: 'schirm', name: 'Regenschirm', icon: '☂️', unlock: { stat: 'holes', count: 3 } },
    { id: 'flamingo', name: 'Flamingo', icon: '🦩', unlock: { stat: 'wins', count: 1 } },
  ],
  ballTrail: [
    { id: 'keiner', name: 'Keine', icon: '⚪' },
    { id: 'funken', name: 'Funken', icon: '✨' },
    { id: 'blasen', name: 'Seifenblasen', icon: '🫧' },
    { id: 'herzen', name: 'Herzen', icon: '💖' },
    { id: 'regenbogen', name: 'Regenbogen', icon: '🌈', unlock: { stat: 'holes', count: 5 } },
    { id: 'feuer', name: 'Feuer', icon: '🔥', unlock: { stat: 'knockouts', count: 10 } },
    { id: 'konfetti', name: 'Konfetti', icon: '🎊', unlock: { stat: 'wins', count: 1 } },
  ],
};

export function cosmeticDef(slot: CosmeticSlot, id: string): CosmeticDef {
  return COSMETICS[slot].find((c) => c.id === id) ?? COSMETICS[slot][0];
}

export function isUnlocked(def: CosmeticDef, stats: PlayerStats): boolean {
  return !def.unlock || stats[def.unlock.stat] >= def.unlock.count;
}

/** "Nach 2 Matches gespielt" – was zum Freischalten fehlt. */
export function unlockText(def: CosmeticDef): string {
  if (!def.unlock) return '';
  const [one, many] = STAT_LABELS[def.unlock.stat];
  return `🔒 ${def.unlock.count} ${def.unlock.count === 1 ? one : many}`;
}

/** Unbekannte Ids (alte Handys, Manipulation) werden zum Standard. */
export function cleanCosmetics(raw: unknown): Cosmetics {
  const result: Cosmetics = { ...DEFAULT_COSMETICS };
  if (typeof raw !== 'object' || raw === null) return result;
  for (const { slot } of COSMETIC_SLOTS) {
    const id = (raw as Record<string, unknown>)[slot];
    if (typeof id === 'string' && COSMETICS[slot].some((c) => c.id === id)) result[slot] = id;
  }
  return result;
}

export interface EmoteDef {
  id: string;
  icon: string;
  text: string;
}

/** Acht Emotes fürs Rad am Handy. */
export const EMOTES: readonly EmoteDef[] = [
  { id: 'hallo', icon: '👋', text: 'Hallo!' },
  { id: 'lachen', icon: '😂', text: 'Haha!' },
  { id: 'jubel', icon: '🎉', text: 'Jaaa!' },
  { id: 'cool', icon: '😎', text: 'Läuft.' },
  { id: 'wut', icon: '😡', text: 'Grrr!' },
  { id: 'schock', icon: '😱', text: 'Oh nein!' },
  { id: 'applaus', icon: '👏', text: 'Bravo!' },
  { id: 'gg', icon: '🤝', text: 'Gut gespielt' },
];

export const EMOTES_BY_ID: ReadonlyMap<string, EmoteDef> = new Map(EMOTES.map((e) => [e.id, e]));
/** Mindestabstand zwischen zwei Emotes desselben Handys (ms). */
export const EMOTE_COOLDOWN_MS = 1200;
