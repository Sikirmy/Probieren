// Reihenfolge der Spieler während und nach einem Loch.
// Bis das Punktesystem kommt (Meilenstein 4), gilt: Wer zuerst einlocht, liegt vorn;
// alle anderen sind nach der Entfernung ihres Balls zum Loch sortiert.

import type { PlayerId } from '@krawall/shared';

export interface RankEntry {
  id: PlayerId;
  /** Sekunden bis zum Einlochen oder null. */
  holedAt: number | null;
  strokes: number;
  /** Distanz Ball -> Loch in m. */
  dist: number;
}

export function rankOrder(entries: readonly RankEntry[]): RankEntry[] {
  return [...entries].sort((a, b) => {
    if (a.holedAt !== null && b.holedAt !== null) return a.holedAt - b.holedAt || a.strokes - b.strokes;
    if (a.holedAt !== null) return -1;
    if (b.holedAt !== null) return 1;
    return a.dist - b.dist || a.strokes - b.strokes;
  });
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
