// Look pro Landschaft (Biom): Bodenfarben, Himmel und Licht, Baumarten, Landschaft rund um den Platz und
// Kleinzeug. Die Simulation kennt davon nichts – nur die Untergründe zählen dort.

import type { Biome, SurfaceType } from '@krawall/shared';
import { SURFACE_COLORS } from './palette';

/** Baumarten, siehe trees.ts. */
export type TreeKind = 'pine' | 'round' | 'snowpine' | 'cactus' | 'palm' | 'deadtree';

/** Farbton-Bereich als HSL: [Farbton von, Farbton bis, Sättigung, Helligkeit von, Helligkeit bis]. */
export type HslRange = readonly [number, number, number, number, number];

export interface BiomeTheme {
  /** Welche Landschaft (für Deko und Effekte). */
  id: Biome;
  surfaces: Record<SurfaceType, number>;
  sky: { zenith: number; horizon: number; ground: number; fogNear: number; fogFar: number };
  light: { hemiSky: number; hemiGround: number; hemi: number; sun: number; sunIntensity: number };
  /** `lava`: glühende, fliessende Lava statt Wasser (nur Grafik – spielt sich wie Wasser). */
  water: { shallow: number; deep: number; lava?: boolean };
  /** Zwei Baumarten; `mix` = Anteil der ersten. */
  trees: { kinds: readonly [TreeKind, TreeKind]; mix: number; crowns: readonly [HslRange, HslRange] };
  rocks: HslRange;
  /** Landschaft: Boden nahe, Hügel, Ferne, Berge. */
  land: { near: number; hill: number; far: number; mountain: number; mountainGlow: number; hills: number; forest: number; mesas?: boolean; sea?: boolean };
  /** Schwebende Inseln: Erdschicht, Fels darunter und was am Rand hängt (Ranken, Eiszapfen, Glut) oder nichts. */
  island: { soil: number; rock: number; hanging: number | null; hangingKind: 'vine' | 'cone' };
  /** Kleinzeug: Gras (Anteil 0–1), Blumen ja/nein, Büsche. */
  grass: { amount: number; hsl: HslRange };
  flowers: boolean;
  bushes: { amount: number; hsl: HslRange };
  /** Kappe auf Steinen und Mauern (Moos, Schnee) oder null. */
  propCap: number | null;
}

const WALD: BiomeTheme = {
  id: 'wald',
  surfaces: SURFACE_COLORS,
  sky: { zenith: 0x2b8cf0, horizon: 0xc8f0ff, ground: 0x9fd8b0, fogNear: 180, fogFar: 980 },
  light: { hemiSky: 0xdff2ff, hemiGround: 0x6a9a3c, hemi: 1.45, sun: 0xfff0d2, sunIntensity: 2.6 },
  water: { shallow: 0x5fe0e8, deep: 0x1f86c9 },
  trees: { kinds: ['pine', 'round'], mix: 0.72, crowns: [[0.36, 0.42, 0.55, 0.28, 0.38], [0.25, 0.32, 0.55, 0.28, 0.38]] },
  rocks: [0.6, 0.6, 0.06, 0.5, 0.62],
  land: { near: SURFACE_COLORS.rough, hill: 0x4f9b45, far: 0x7fb486, mountain: 0x8fb7c9, mountainGlow: 0x9cc6da, hills: 1, forest: 1 },
  grass: { amount: 1, hsl: [0.27, 0.32, 0.55, 0.42, 0.52] },
  flowers: true,
  bushes: { amount: 1, hsl: [0.29, 0.35, 0.5, 0.3, 0.38] },
  propCap: 0x7acb4e,
  island: { soil: 0x8a5a34, rock: 0x8d8f9e, hanging: 0x3f9f3a, hangingKind: 'vine' },
};

const WUESTE: BiomeTheme = {
  id: 'wueste',
  surfaces: {
    ...SURFACE_COLORS,
    // Bewässerte Bahnen leuchten im Wüstensand, das Rough ist trockener, rötlicher Sand.
    fairway: 0x7dd248,
    green: 0xa2ec62,
    rough: 0xe8b46a,
    sand: 0xf7e2a8,
    rock: 0xb8714a,
    water: 0x2f9c9c,
  },
  sky: { zenith: 0x1f8fe8, horizon: 0xffe6c2, ground: 0xf0c48a, fogNear: 190, fogFar: 1000 },
  light: { hemiSky: 0xfff0d8, hemiGround: 0xc98a48, hemi: 1.35, sun: 0xffe8c4, sunIntensity: 2.8 },
  water: { shallow: 0x6ff0dc, deep: 0x1aa4b4 },
  trees: { kinds: ['cactus', 'palm'], mix: 0.7, crowns: [[0.3, 0.36, 0.45, 0.3, 0.4], [0.24, 0.3, 0.55, 0.3, 0.38]] },
  rocks: [0.04, 0.07, 0.4, 0.45, 0.58],
  land: { near: 0xdcae6c, hill: 0xd99a5e, far: 0xe7bd8c, mountain: 0xc9845c, mountainGlow: 0xe8b08a, hills: 0.8, forest: 0.35, mesas: true },
  grass: { amount: 0.25, hsl: [0.1, 0.13, 0.5, 0.5, 0.6] },
  flowers: false,
  bushes: { amount: 0.8, hsl: [0.16, 0.2, 0.3, 0.33, 0.42] },
  propCap: null,
  island: { soil: 0xd98a4e, rock: 0xc0704a, hanging: null, hangingKind: 'vine' },
};

const SCHNEE: BiomeTheme = {
  id: 'schnee',
  surfaces: {
    ...SURFACE_COLORS,
    // Gespurte Bahnen bleiben grün (gut lesbar), daneben liegt Schnee.
    fairway: 0x68c25a,
    green: 0x8fe070,
    rough: 0xeef4fb,
    sand: 0xc9bfae,
    ice: 0xa9e2fb,
    rock: 0x7f8796,
  },
  sky: { zenith: 0x3f7ee0, horizon: 0xf0e6f4, ground: 0xdfe9f2, fogNear: 160, fogFar: 880 },
  light: { hemiSky: 0xe8f0ff, hemiGround: 0xa8b3d8, hemi: 1.3, sun: 0xffeedc, sunIntensity: 2.4 },
  water: { shallow: 0x8fe8f4, deep: 0x2a7fb8 },
  trees: { kinds: ['snowpine', 'pine'], mix: 0.75, crowns: [[0.4, 0.46, 0.4, 0.22, 0.3], [0.4, 0.46, 0.4, 0.2, 0.28]] },
  rocks: [0.6, 0.62, 0.08, 0.42, 0.55],
  land: { near: 0xeef4fb, hill: 0xe2ebf4, far: 0xcfdcea, mountain: 0xb9cde0, mountainGlow: 0xe6f0fa, hills: 1.4, forest: 0.8 },
  grass: { amount: 0, hsl: [0.27, 0.32, 0.55, 0.42, 0.52] },
  flowers: false,
  bushes: { amount: 0.5, hsl: [0.58, 0.6, 0.2, 0.86, 0.94] },
  propCap: 0xf6fbff,
  island: { soil: 0x8f97b0, rock: 0x7d88a6, hanging: 0xcff2ff, hangingKind: 'cone' },
};

const STRAND: BiomeTheme = {
  id: 'strand',
  surfaces: {
    ...SURFACE_COLORS,
    // Satte Tropenwiese, schneeweisser Sand, Korallenfels.
    fairway: 0x52d36a,
    green: 0x95f27a,
    rough: 0x6cc24c,
    sand: 0xfff1c8,
    rock: 0xc98a72,
    wood: 0xc08a52,
    water: 0x2fc6d8,
  },
  sky: { zenith: 0x1696f2, horizon: 0xd6fbff, ground: 0xbfeee0, fogNear: 200, fogFar: 1100 },
  light: { hemiSky: 0xe2f7ff, hemiGround: 0x7ab85a, hemi: 1.45, sun: 0xfff3dc, sunIntensity: 2.75 },
  water: { shallow: 0x7ff6e4, deep: 0x118fd0 },
  trees: { kinds: ['palm', 'round'], mix: 0.62, crowns: [[0.25, 0.31, 0.62, 0.3, 0.4], [0.3, 0.38, 0.62, 0.28, 0.38]] },
  rocks: [0.03, 0.06, 0.3, 0.55, 0.68],
  land: { near: 0xf6e2a8, hill: 0x5fb44a, far: 0x86c890, mountain: 0x6fae8e, mountainGlow: 0xa6dcc8, hills: 0.9, forest: 0.55, sea: true },
  grass: { amount: 0.7, hsl: [0.26, 0.31, 0.6, 0.42, 0.52] },
  flowers: true,
  bushes: { amount: 1, hsl: [0.3, 0.36, 0.55, 0.3, 0.38] },
  propCap: null,
  island: { soil: 0xe0bb80, rock: 0xb88a6e, hanging: 0x3f9f3a, hangingKind: 'vine' },
};

const VULKAN: BiomeTheme = {
  id: 'vulkan',
  surfaces: {
    ...SURFACE_COLORS,
    // Grüne Bahnen auf dunkler Asche – gut lesbar; Bunker aus schwarzem Vulkansand, Fels aus Basalt.
    fairway: 0x5cbf4a,
    green: 0x8fe46a,
    rough: 0x6a5560,
    sand: 0x2f2a36,
    rock: 0x4a4250,
    ice: 0x6a5aa0,
    wood: 0x8a5a3a,
    water: 0xff6a20,
  },
  sky: { zenith: 0x40306a, horizon: 0xffa070, ground: 0x6a4040, fogNear: 150, fogFar: 860 },
  light: { hemiSky: 0xffe0cc, hemiGround: 0x9a5040, hemi: 1.35, sun: 0xffd0a0, sunIntensity: 2.55 },
  water: { shallow: 0xffe060, deep: 0xff3a10, lava: true },
  trees: { kinds: ['pine', 'deadtree'], mix: 0.55, crowns: [[0.42, 0.5, 0.3, 0.2, 0.28], [0.03, 0.06, 0.15, 0.1, 0.16]] },
  rocks: [0.72, 0.8, 0.1, 0.22, 0.32],
  land: { near: 0x5a4852, hill: 0x463a46, far: 0x5c4a58, mountain: 0x3a2e3a, mountainGlow: 0xff6a3a, hills: 1.6, forest: 0.35 },
  grass: { amount: 0.18, hsl: [0.12, 0.16, 0.35, 0.4, 0.5] },
  flowers: false,
  bushes: { amount: 0.45, hsl: [0.4, 0.46, 0.25, 0.22, 0.3] },
  propCap: null,
  island: { soil: 0x4a3638, rock: 0x3a3240, hanging: 0xff7a2a, hangingKind: 'cone' },
};

const THEMES: Partial<Record<Biome, BiomeTheme>> = { wald: WALD, wueste: WUESTE, schnee: SCHNEE, strand: STRAND, vulkan: VULKAN };

/** Look eines Bioms; unbekannte Biome sehen aus wie der Wald. */
export function biomeTheme(biome: Biome | undefined): BiomeTheme {
  return (biome && THEMES[biome]) || WALD;
}
