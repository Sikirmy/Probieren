// Look pro Landschaft (Biom): Bodenfarben, Himmel und Licht, Baumarten, Landschaft rund um den Platz und
// Kleinzeug. Die Simulation kennt davon nichts – nur die Untergründe zählen dort.

import type { Biome, SurfaceType } from '@krawall/shared';
import { SURFACE_COLORS } from './palette';

/** Baumarten, siehe trees.ts. */
export type TreeKind = 'pine' | 'round' | 'snowpine' | 'cactus' | 'palm';

/** Farbton-Bereich als HSL: [Farbton von, Farbton bis, Sättigung, Helligkeit von, Helligkeit bis]. */
export type HslRange = readonly [number, number, number, number, number];

export interface BiomeTheme {
  surfaces: Record<SurfaceType, number>;
  sky: { zenith: number; horizon: number; ground: number; fogNear: number; fogFar: number };
  light: { hemiSky: number; hemiGround: number; hemi: number; sun: number; sunIntensity: number };
  water: { shallow: number; deep: number };
  /** Zwei Baumarten; `mix` = Anteil der ersten. */
  trees: { kinds: readonly [TreeKind, TreeKind]; mix: number; crowns: readonly [HslRange, HslRange] };
  rocks: HslRange;
  /** Landschaft: Boden nahe, Hügel, Ferne, Berge. */
  land: { near: number; hill: number; far: number; mountain: number; mountainGlow: number; hills: number; forest: number; mesas?: boolean };
  /** Kleinzeug: Gras (Anteil 0–1), Blumen ja/nein, Büsche. */
  grass: { amount: number; hsl: HslRange };
  flowers: boolean;
  bushes: { amount: number; hsl: HslRange };
}

const WALD: BiomeTheme = {
  surfaces: SURFACE_COLORS,
  sky: { zenith: 0x3d9be8, horizon: 0xcdeefa, ground: 0x9fd0b0, fogNear: 170, fogFar: 950 },
  light: { hemiSky: 0xd8f0ff, hemiGround: 0x5a8a3c, hemi: 1.35, sun: 0xffeccc, sunIntensity: 2.7 },
  water: { shallow: 0x5fe0e8, deep: 0x1f86c9 },
  trees: { kinds: ['pine', 'round'], mix: 0.72, crowns: [[0.36, 0.42, 0.55, 0.28, 0.38], [0.25, 0.32, 0.55, 0.28, 0.38]] },
  rocks: [0.6, 0.6, 0.06, 0.5, 0.62],
  land: { near: SURFACE_COLORS.rough, hill: 0x4f9b45, far: 0x7fb486, mountain: 0x8fb7c9, mountainGlow: 0x9cc6da, hills: 1, forest: 1 },
  grass: { amount: 1, hsl: [0.27, 0.32, 0.55, 0.42, 0.52] },
  flowers: true,
  bushes: { amount: 1, hsl: [0.29, 0.35, 0.5, 0.3, 0.38] },
};

const WUESTE: BiomeTheme = {
  surfaces: {
    ...SURFACE_COLORS,
    // Bewässerte Bahnen leuchten im Wüstensand, das Rough ist trockener, rötlicher Sand.
    fairway: 0x86c64a,
    green: 0xa6e264,
    rough: 0xdcae6c,
    sand: 0xf7e2a8,
    rock: 0xb8714a,
    water: 0x2f9c9c,
  },
  sky: { zenith: 0x3f9ae6, horizon: 0xf8e7c8, ground: 0xe6c48e, fogNear: 180, fogFar: 1000 },
  light: { hemiSky: 0xfff0d8, hemiGround: 0xb98a50, hemi: 1.3, sun: 0xfff0d0, sunIntensity: 2.9 },
  water: { shallow: 0x6ff0dc, deep: 0x1aa4b4 },
  trees: { kinds: ['cactus', 'palm'], mix: 0.7, crowns: [[0.3, 0.36, 0.45, 0.3, 0.4], [0.24, 0.3, 0.55, 0.3, 0.38]] },
  rocks: [0.04, 0.07, 0.4, 0.45, 0.58],
  land: { near: 0xdcae6c, hill: 0xd99a5e, far: 0xe7bd8c, mountain: 0xc9845c, mountainGlow: 0xe8b08a, hills: 0.8, forest: 0.35, mesas: true },
  grass: { amount: 0.25, hsl: [0.1, 0.13, 0.5, 0.5, 0.6] },
  flowers: false,
  bushes: { amount: 0.8, hsl: [0.16, 0.2, 0.3, 0.33, 0.42] },
};

const SCHNEE: BiomeTheme = {
  surfaces: {
    ...SURFACE_COLORS,
    // Gespurte Bahnen bleiben grün (gut lesbar), daneben liegt Schnee.
    fairway: 0x74b862,
    green: 0x95d870,
    rough: 0xeef4fb,
    sand: 0xc9bfae,
    ice: 0xa9e2fb,
    rock: 0x7f8796,
  },
  sky: { zenith: 0x4f8fd6, horizon: 0xe3eef8, ground: 0xdfe9f2, fogNear: 150, fogFar: 850 },
  light: { hemiSky: 0xe4f2ff, hemiGround: 0x9fb3c8, hemi: 1.25, sun: 0xfff6ea, sunIntensity: 2.4 },
  water: { shallow: 0x8fe8f4, deep: 0x2a7fb8 },
  trees: { kinds: ['snowpine', 'pine'], mix: 0.75, crowns: [[0.4, 0.46, 0.4, 0.22, 0.3], [0.4, 0.46, 0.4, 0.2, 0.28]] },
  rocks: [0.6, 0.62, 0.08, 0.42, 0.55],
  land: { near: 0xeef4fb, hill: 0xe2ebf4, far: 0xcfdcea, mountain: 0xb9cde0, mountainGlow: 0xe6f0fa, hills: 1.4, forest: 0.8 },
  grass: { amount: 0, hsl: [0.27, 0.32, 0.55, 0.42, 0.52] },
  flowers: false,
  bushes: { amount: 0.5, hsl: [0.58, 0.6, 0.2, 0.86, 0.94] },
};

const THEMES: Partial<Record<Biome, BiomeTheme>> = { wald: WALD, wueste: WUESTE, schnee: SCHNEE };

/** Look eines Bioms; unbekannte Biome sehen aus wie der Wald. */
export function biomeTheme(biome: Biome | undefined): BiomeTheme {
  return (biome && THEMES[biome]) || WALD;
}
