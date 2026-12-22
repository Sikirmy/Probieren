// Gemeinsame Schnittstelle aller Minispiele. Ein Spiel rechnet nur auf dem Hauptbildschirm; sein `state` ist
// ein schlichtes JSON-Objekt, das unverändert an weitere Bildschirme geht. Die Ansicht liest nur `state`.
//
// Damit andere Bildschirme zwischen zwei Ständen weich überblenden können (siehe core/blend.ts), heissen
// Positionen immer x/y/z (im Rennen s/d/h) und Drehwinkel immer `a`.

import { clamp, mulberry32 } from '@krawall/shared';
import type { FairEventKind, FairFx, FairPad, FairPrize, GameId, PersonId, PlayerId } from '@krawall/shared';

export interface FairInput {
  /** Stick: x = rechts, y = nach vorn. */
  mx: number;
  my: number;
  /** Zieldrehung seit dem letzten Schritt (rechts / hoch positiv). */
  ax: number;
  ay: number;
  /** Neigung des Handys; nur gültig mit `sensor`. */
  tx: number;
  ty: number;
  sensor: boolean;
  a: boolean;
  b: boolean;
  /** Ducken bzw. rutschen. */
  c: boolean;
  ev: { e: FairEventKind; x?: number; y?: number; v?: number; d?: string }[];
}

export const idle = (): FairInput => ({ mx: 0, my: 0, ax: 0, ay: 0, tx: 0, ty: 0, sensor: false, a: false, b: false, c: false, ev: [] });

export interface Slot {
  id: PlayerId;
  bot: boolean;
  person?: PersonId;
}

export type PadInfo = Omit<FairPad, 't'>;

export abstract class MiniGame<S extends { t: number } = { t: number }> {
  abstract readonly id: GameId;
  abstract state: S;
  /** Vorbei: Es folgt die Rangliste. */
  over = false;
  fx: FairFx[] = [];
  /** Kurze Rückmeldungen ans Handy (Vibration). */
  buzz: { id: PlayerId; k: string }[] = [];
  protected readonly rnd: () => number;

  constructor(
    protected readonly slots: Slot[],
    seed: number,
  ) {
    this.rnd = mulberry32(seed);
  }

  abstract step(dt: number, input: (id: PlayerId) => FairInput): void;
  /** Eingabe eines Bots für diesen Schritt. */
  abstract bot(id: PlayerId, dt: number): FairInput;
  abstract pad(id: PlayerId): PadInfo;
  abstract result(): { ranks: PlayerId[][]; prizes: FairPrize[] };

  protected emit(k: string, at?: { x?: number; y?: number; z?: number }, id?: PlayerId, v?: number): void {
    this.fx.push({ k, x: at?.x, y: at?.y, z: at?.z, id, v });
  }

  protected range(lo: number, hi: number): number {
    return lo + this.rnd() * (hi - lo);
  }

  protected pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.rnd() * list.length)];
  }

  protected shuffled<T>(list: readonly T[]): T[] {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(this.rnd() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  /** Zwei Teams: Menschen und Bots je möglichst gleich verteilt. */
  protected teams(): [PlayerId[], PlayerId[]] {
    const out: [PlayerId[], PlayerId[]] = [[], []];
    for (const s of [...this.shuffled(this.slots.filter((q) => !q.bot)), ...this.shuffled(this.slots.filter((q) => q.bot))]) {
      out[out[0].length <= out[1].length ? 0 : 1].push(s.id);
    }
    return out;
  }
}

/** Plätze aus Punkten: gleiche Punkte = gleicher Platz. */
export function rankBy<T extends { id: PlayerId }>(list: readonly T[], score: (p: T) => number): PlayerId[][] {
  const sorted = [...list].sort((a, b) => score(b) - score(a));
  const out: PlayerId[][] = [];
  let last = NaN;
  for (const p of sorted) {
    const s = score(p);
    if (s === last) out[out.length - 1].push(p.id);
    else out.push([p.id]);
    last = s;
  }
  return out;
}

/** Wer hat am meisten (mindestens `min`)? Für Sonderpreise. */
export function most<T extends { id: PlayerId }>(list: readonly T[], score: (p: T) => number, min = 1): T | null {
  const best = [...list].sort((a, b) => score(b) - score(a))[0];
  return best && score(best) >= min ? best : null;
}

export const hypot = Math.hypot;
export { clamp };
