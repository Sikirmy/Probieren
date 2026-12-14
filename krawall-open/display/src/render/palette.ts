// Farben der Welt. Knallbunt, Low-Poly-Cartoon.

import type { SurfaceType } from '@krawall/shared';

export const SURFACE_COLORS: Record<SurfaceType, number> = {
  fairway: 0x74d64a,
  green: 0xa8ef5c,
  rough: 0x3c9a3a,
  sand: 0xf3d88a,
  ice: 0xcdf3ff,
  wood: 0xb67a3d,
  rock: 0x8d94a3,
  // Seegrund – liegt unter der halbtransparenten Wasserfläche.
  water: 0x2b7f9c,
};

export const SKY_COLOR = 0x8fd8ff;
export const WATER_COLOR = 0x35c3f2;
export const CHECKPOINT_INACTIVE = 0xff4a4a;
export const CHECKPOINT_ACTIVE = 0x48ff7c;
