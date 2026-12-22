import type { MiniId } from '@krawall/shared';
import { Angeln } from './angeln';
import { Duell } from './duell';
import { Kellner } from './kellner';
import { Kritzel } from './kritzel';
import type { MiniGame, Slot } from './MiniGame';
import { Rennen } from './rennen';
import { Sumo } from './sumo';
import { Tennis } from './tennis';
import { Tomaten } from './tomaten';
import { Tresor } from './tresor';

/** Alle Minispiele. Ein neues Spiel braucht nur einen Eintrag hier, eine Ansicht und seine Texte in shared/src/fair.ts. */
export const GAMES: Record<MiniId, (slots: Slot[], seed: number) => MiniGame> = {
  sumo: (s, seed) => new Sumo(s, seed),
  tennis: (s, seed) => new Tennis(s, seed),
  tomaten: (s, seed) => new Tomaten(s, seed),
  rennen: (s, seed) => new Rennen(s, seed),
  duell: (s, seed) => new Duell(s, seed),
  kellner: (s, seed) => new Kellner(s, seed),
  kritzel: (s, seed) => new Kritzel(s, seed),
  angeln: (s, seed) => new Angeln(s, seed),
  tresor: (s, seed) => new Tresor(s, seed),
};
