// Dünne Hülle um Rapier: Initialisierung und Kollisionsgruppen.

import RAPIER from '@dimforge/rapier3d-compat';

export { RAPIER };

let ready: Promise<void> | null = null;

/** Lädt das WASM-Modul. Muss vor der ersten SimWorld abgewartet werden. */
export function initPhysics(): Promise<void> {
  return (ready ??= RAPIER.init());
}

export const GROUP = {
  STATIC: 0x0001,
  PLAYER: 0x0002,
  BALL: 0x0004,
  CART: 0x0008,
} as const;

/** Rapier-Interaktionsgruppen: obere 16 Bit = Mitgliedschaft, untere 16 Bit = Filter. */
export function groups(member: number, filter: number): number {
  return ((member << 16) | filter) >>> 0;
}

export const STATIC_GROUPS = groups(GROUP.STATIC, GROUP.PLAYER | GROUP.BALL | GROUP.CART);
/** Spieler schieben keine Bälle: Treffer Ball <-> Spieler wertet die Spiellogik aus, nicht die Physik. */
export const PLAYER_GROUPS = groups(GROUP.PLAYER, GROUP.STATIC | GROUP.CART);
export const BALL_GROUPS = groups(GROUP.BALL, GROUP.STATIC | GROUP.BALL | GROUP.CART);
/** Für Abfragen "was ist fester Boden?" (Strahl nach unten). */
export const GROUND_QUERY = groups(GROUP.PLAYER | GROUP.BALL, GROUP.STATIC);
