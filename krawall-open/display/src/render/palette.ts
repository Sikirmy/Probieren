// Farben der Welt. Knallbunt, Low-Poly-Cartoon.

import type { SurfaceType } from '@krawall/shared';

export const SURFACE_COLORS: Record<SurfaceType, number> = {
  fairway: 0x5fd03c,
  green: 0x8ff05a,
  rough: 0x3c9f36,
  sand: 0xf7d98a,
  ice: 0xcdf3ff,
  wood: 0xb67a3d,
  rock: 0x8d94a3,
  // Seegrund – liegt unter der halbtransparenten Wasserfläche.
  water: 0x2b7f9c,
};

/** Horizont: auch die Farbe des Nebels, damit die Ferne nahtlos im Himmel verschwindet. */
export const SKY_HORIZON = 0xcdeefa;
export const SKY_ZENITH = 0x2b8cf0;
export const SKY_COLOR = SKY_HORIZON;
/** Richtung zur Sonne (wie das Sonnenlicht in Stage). */
export const SUN_DIR = { x: 60, y: 110, z: -45 };
export const WATER_COLOR = 0x35c3f2;
export const CHECKPOINT_INACTIVE = 0xff4a4a;
export const CHECKPOINT_ACTIVE = 0x48ff7c;
