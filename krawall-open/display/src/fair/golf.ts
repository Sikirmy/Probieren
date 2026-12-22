// Ein Loch Golf mitten im Turnier: Der Hauptbildschirm wechselt zur Golf-Seite und kommt mit den Plätzen zurück.
// Beide Seiten reichen sich den Stand über den Sitzungsspeicher des Browsers weiter; die Handys folgen über den Raum.

import type { FairPlayer, FairState, GameId, PersonId, PlayerId } from '@krawall/shared';

export interface FairSave {
  state: FairState;
  jokers: PlayerId[];
  played: GameId[];
}

export interface GolfTrip {
  save: FairSave;
  /** Erst nach dem Loch da. Fehlt es bei der Rückkehr, zählt das Spiel nicht. */
  ranks?: PlayerId[][];
}

const KEY = 'wobble.golf';
export const GOLF_URL = '/golf?turnier';

export function packTrip(trip: GolfTrip): void {
  sessionStorage.setItem(KEY, JSON.stringify(trip));
}

export function readTrip(): GolfTrip | null {
  try {
    const trip = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as GolfTrip | null;
    return trip && Array.isArray(trip.save?.state?.players) ? trip : null;
  } catch {
    return null;
  }
}

export function endTrip(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // ohne Speicher gab es auch keinen Ausflug
  }
}

/** Farben und Figuren vom Rummel in die des Golfplatzes übersetzen. */
const COLORS = [0, 1, 3, 4, 6, 5, 2, 7];
const GOLFER: Record<PersonId, string> = { lotte: 'rita', bruno: 'bernd', kofi: 'dieter', gerda: 'wanda' };

export function golfProfile(p: FairPlayer): { name: string; color: number; character: string } {
  return { name: p.name, color: COLORS[p.color] ?? 0, character: GOLFER[p.person] };
}

/** Plätze aus Punkten; Gleichstand teilt sich den Platz. */
export function groupRanks(rows: readonly { id: PlayerId; total: number }[], all: readonly PlayerId[]): PlayerId[][] {
  const out: PlayerId[][] = [];
  let last = NaN;
  for (const r of [...rows].sort((a, b) => b.total - a.total)) {
    if (!all.includes(r.id)) continue;
    if (r.total === last) out[out.length - 1].push(r.id);
    else out.push([r.id]);
    last = r.total;
  }
  const missing = all.filter((id) => !out.some((g) => g.includes(id)));
  if (missing.length > 0) out.push(missing);
  return out;
}
