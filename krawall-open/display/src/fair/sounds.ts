// Welches Ereignis klingt wie? Alle Töne kommen aus dem gemeinsamen Klang-Baukasten (audio/Sound.ts).

import type { FairFx, FairState } from '@krawall/shared';
import type { Sound } from '../audio/Sound';

const PLAY: Record<string, (s: Sound, v: number) => void> = {
  bereit: (s) => s.readyBlip(),
  stimme: (s) => s.readyBlip(),
  gewaehlt: (s) => s.pickup(),
  'phase.wahl': (s) => s.whoosh(),
  'phase.play': (s) => s.go(),
  'phase.ende': (s) => s.alarm(),
  'phase.result': (s) => s.fanfare(),
  'phase.final': (s) => s.victory(),
  gong: (s) => s.go(),
  hui: (s) => s.whoosh(),
  bumm: (s, v) => (v > 7 ? s.boom(0.5) : s.boing()),
  platsch: (s) => s.splash(),
  mampf: (s) => s.pickup(),
  bruch: (s) => s.thunder(),
  plopp: (s) => s.boxPop(),
  sieg: (s) => s.fanfare(),
  pfanne: (s) => s.block(),
  perfekt: (s) => {
    s.block();
    s.pickup();
  },
  feuer: (s) => s.boom(0.7),
  schmetter: (s) => s.boom(0.6),
  zutat: (s) => s.boxPop(),
  tock: (s) => s.bounce(4),
  luft: (s) => s.swing(),
  punkt: (s) => s.fanfare(),
  melone: (s) => s.shotgun(),
  ko: (s) => s.hit(true),
  krach: (s) => s.boom(0.8),
  nimm: (s) => s.pickup(),
  laden: (s) => s.swing(),
  hopp: (s) => s.jump(),
  schuss: (s) => s.bounce(5),
  gurke: (s) => s.gunshot(),
  hieb: (s) => s.swing(),
  treff: (s) => s.hit(false),
  konter: (s) => s.hit(true),
  loeffel: (s) => s.shove(),
  knoedel: (s) => s.shove(),
  kippel: (s) => s.whoosh(),
  knack: (s) => s.boxPop(),
  dash: (s) => s.whoosh(),
  rutsch: (s) => s.shove(),
  mehl: (s) => s.boxPop(),
  kaese: (s) => s.grow(),
  chili: (s) => s.rocket(),
  tee: (s) => s.pickup(),
  trick: (s) => s.emote(),
  quietsch: (s) => s.swing(),
  runde: (s) => s.checkpoint(),
  schub: (s) => s.rocket(),
  heu: (s) => s.hit(false),
  flutsch: (s) => s.boing(true),
  schnatter: (s) => s.cartHorn(),
  gans: (s) => s.cartHorn(),
  maeh: (s) => s.emote(),
  zaun: (s) => s.block(),
  paket: (s) => s.boxPop(),
  rempel: (s) => s.shove(),
  schirm: (s) => s.grow(),
  rumms: (s) => s.bounce(6),
  ziel: (s) => s.fanfare(),
  zieht: (s) => s.go(),
  spritz: (s) => s.splash(),
  frueh: (s) => s.alarm(),
  ding: (s) => s.readyBlip(),
  huhn: (s) => s.cartHorn(),
  trug: (s) => s.flash(),
  zog: (s) => s.gunshot(),
  klirr: (s) => s.hit(true),
  klingel: (s) => s.readyBlip(),
  teller: (s) => s.bounce(3),
  serviert: (s) => s.pickup(),
  satt: (s) => s.checkpoint(),
  // Kritzelkampf
  warnung: (s) => s.alarm(),
  radiert: (s) => s.hit(true),
  // Angelkönig
  wurf: (s) => s.whoosh(),
  plopp2: (s) => s.splash(),
  zuppel: (s) => s.bounce(2),
  biss: (s) => s.alarm(),
  dran: (s) => s.swing(),
  zerrt: (s) => s.splash(),
  fang: (s, v) => (v >= 2 ? s.fanfare() : s.pickup()),
  stiefel: (s) => s.boing(true),
  riss: (s) => s.gunshot(),
  leer: (s) => s.swing(),
  weg: (s) => s.splash(),
  geklaut: (s) => s.cartHorn(),
  gold: (s) => s.checkpoint(),
  // Tresorknacker
  hm: (s) => s.emote(),
  licht: (s) => s.flash(),
  puh: (s) => s.swing(),
  erwischt: (s) => s.alarm(),
  hatschi: (s) => s.shove(),
  klack: (s) => s.block(),
  offen: (s) => s.fanfare(),
};

let count = 0;

export function playFx(sound: Sound, fx: FairFx[]): void {
  for (const e of fx) PLAY[e.k]?.(sound, e.v ?? 0);
}

export function playState(sound: Sound, s: FairState): void {
  sound.setMood(s.phase === 'play' || s.phase === 'count' ? (s.round === s.rounds && !s.single ? 'final' : 'play') : s.phase === 'result' || s.phase === 'final' ? 'result' : 'lobby');
  const n = s.phase === 'count' ? Math.ceil(s.left) : 0;
  if (n !== count && n > 0) sound.countdown();
  count = n;
}
