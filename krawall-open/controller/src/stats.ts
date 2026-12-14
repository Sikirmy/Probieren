// Eigene Statistik im localStorage des Handys: Matches, Siege, Einlochen, Knockouts.
// Daraus wird Kosmetik freigeschaltet (MVP ohne Account).

import { BALANCING, COSMETICS, COSMETIC_SLOTS, EMPTY_STATS, isUnlocked } from '@krawall/shared';
import type { CosmeticDef, DisplayToController, PlayerStats } from '@krawall/shared';

const KEY = 'krawall.stats';

export function loadStats(): PlayerStats {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<PlayerStats> | null;
    const stats = { ...EMPTY_STATS };
    if (saved) for (const key of Object.keys(stats) as (keyof PlayerStats)[]) {
      const v = saved[key];
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) stats[key] = Math.floor(v);
    }
    return stats;
  } catch {
    return { ...EMPTY_STATS };
  }
}

function saveStats(stats: PlayerStats): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(stats));
  } catch {
    // privater Modus: gilt nur für diese Sitzung
  }
}

function unlockedSet(stats: PlayerStats): Set<CosmeticDef> {
  const set = new Set<CosmeticDef>();
  for (const { slot } of COSMETIC_SLOTS) for (const def of COSMETICS[slot]) if (isUnlocked(def, stats)) set.add(def);
  return set;
}

/**
 * Zählt mit, was das Display meldet. Liefert die Kosmetik, die durch diese Nachricht neu frei wurde.
 * `myId` = eigene Spieler-Id; Zuschauer zählen nicht.
 */
export function trackStats(msg: DisplayToController, myId: string | null, isPlayer: boolean): { stats: PlayerStats; unlocked: CosmeticDef[] } | null {
  if (!myId || !isPlayer) return null;
  const before = loadStats();
  const stats = { ...before };
  if (msg.t === 'holeResult' && msg.you) {
    for (const line of msg.you) {
      if (line.reason === 'placement') stats.holes++;
      if (line.reason === 'knockout') stats.knockouts += Math.round(line.points / Math.max(1, BALANCING.scoring.knockout));
    }
  } else if (msg.t === 'matchResult') {
    if (!msg.rows.some((r) => r.id === myId)) return null;
    stats.matches++;
    if (msg.winners.includes(myId)) stats.wins++;
  } else {
    return null;
  }
  saveStats(stats);
  const old = unlockedSet(before);
  const unlocked = [...unlockedSet(stats)].filter((def) => !old.has(def));
  return { stats, unlocked };
}
