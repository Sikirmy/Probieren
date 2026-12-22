// Spielerprofil im localStorage des Handys (Name, Farbe, Charakter, Kosmetik).

import { CHARACTERS, DEFAULT_COSMETICS, PLAYER_COLORS } from '@krawall/shared';
import type { PlayerProfile } from '@krawall/shared';

const KEY = 'krawall.profile';

export function loadProfile(): PlayerProfile {
  const fallback: PlayerProfile = {
    name: '',
    color: Math.floor(Math.random() * PLAYER_COLORS.length),
    character: CHARACTERS[0].id,
    cosmetics: { ...DEFAULT_COSMETICS },
  };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<PlayerProfile> | null;
    // Kommt das Handy von Wobble Fair, ist der Name schon bekannt.
    if (!saved) return { ...fallback, name: String((JSON.parse(localStorage.getItem('wobble.profile') ?? '{}') as { name?: string }).name ?? '').slice(0, 14) };
    return {
      name: typeof saved.name === 'string' ? saved.name.slice(0, 14) : '',
      color: Number.isInteger(saved.color) && saved.color! >= 0 && saved.color! < PLAYER_COLORS.length ? saved.color! : fallback.color,
      character: CHARACTERS.some((c) => c.id === saved.character) ? saved.character! : fallback.character,
      cosmetics: { ...DEFAULT_COSMETICS, ...(saved.cosmetics ?? {}) },
    };
  } catch {
    return fallback;
  }
}

export function saveProfile(profile: PlayerProfile): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(profile));
  } catch {
    // Privater Modus o. Ä.: Dann gilt das Profil nur für diese Sitzung.
  }
}
