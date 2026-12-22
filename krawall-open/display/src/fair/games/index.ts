import type { MiniId } from '@krawall/shared';
import { Riesenball } from './ball';
import { Dach } from './dach';
import { Duell } from './duell';
import { Kartoffel } from './kartoffel';
import { Kellner } from './kellner';
import type { MiniGame, Slot } from './MiniGame';
import { Rennen } from './rennen';
import { Sumo } from './sumo';
import { Tennis } from './tennis';
import { Tomaten } from './tomaten';
import { Torten } from './torten';

/** Alle Minispiele. Ein neues Spiel braucht nur einen Eintrag hier, eine Ansicht und seine Texte in shared/src/fair.ts. */
export const GAMES: Record<MiniId, (slots: Slot[], seed: number) => MiniGame> = {
  sumo: (s, seed) => new Sumo(s, seed),
  tennis: (s, seed) => new Tennis(s, seed),
  tomaten: (s, seed) => new Tomaten(s, seed),
  rennen: (s, seed) => new Rennen(s, seed),
  duell: (s, seed) => new Duell(s, seed),
  kellner: (s, seed) => new Kellner(s, seed),
  torten: (s, seed) => new Torten(s, seed),
  dach: (s, seed) => new Dach(s, seed),
  ball: (s, seed) => new Riesenball(s, seed),
  kartoffel: (s, seed) => new Kartoffel(s, seed),
};
