import { describe, expect, it } from 'vitest';
import {
  COSMETICS,
  COSMETIC_SLOTS,
  DEFAULT_SETTINGS,
  EMOTES,
  EMPTY_STATS,
  ITEMS,
  cloneBalancing,
  cleanCosmetics,
  isUnlocked,
  rulesFor,
  unlockText,
} from '../src/index';
import type { MatchSettings } from '../src/index';

const bal = cloneBalancing();
const settings = (patch: Partial<MatchSettings>): MatchSettings => ({ ...DEFAULT_SETTINGS, items: {}, ...patch });

describe('Modi', () => {
  it('Jeder gegen jeden: alle Items, Nahkampf an, keine Teams', () => {
    const rules = rulesFor(settings({ mode: 'ffa' }), bal);
    expect(rules.items).toHaveLength(ITEMS.length);
    expect(rules.melee).toBe(true);
    expect(rules.teams).toBe(0);
    expect(rules.friendlyFire).toBe(false);
  });

  it('Pure Golf: keine Kampf-Items und kein Nahkampf', () => {
    const rules = rulesFor(settings({ mode: 'pure', melee: true }), bal);
    expect(rules.melee).toBe(false);
    expect(rules.items.length).toBeGreaterThan(0);
    for (const id of rules.items) expect(ITEMS.find((i) => i.id === id)?.combat, id).toBe(false);
  });

  it('Teams: Teamzahl und Eigenbeschuss aus den Einstellungen', () => {
    expect(rulesFor(settings({ mode: 'teams', teamCount: 3, friendlyFire: false }), bal)).toMatchObject({ teams: 3, friendlyFire: false });
    expect(rulesFor(settings({ mode: 'teams', teamCount: 2, friendlyFire: true }), bal)).toMatchObject({ teams: 2, friendlyFire: true });
    // Ausserhalb des Team-Modus zählen die Team-Einstellungen nicht.
    expect(rulesFor(settings({ mode: 'ffa', teamCount: 4 }), bal).teams).toBe(0);
  });

  it('Eigene Regeln: Item-Liste, Nahkampf, Respawn und Zeitfaktor', () => {
    const off = ITEMS[0].id;
    const rules = rulesFor(settings({ mode: 'custom', items: { [off]: false }, melee: false, itemRespawn: 40, timeScale: 2 }), bal);
    expect(rules.items).not.toContain(off);
    expect(rules.items).toHaveLength(ITEMS.length - 1);
    expect(rules.melee).toBe(false);
    expect(rules.itemRespawn).toBe(40);
    expect(rules.timeLimit(4)).toBe(bal.match.timeLimitByPar['4'] * 2);
    expect(rules.finishCountdown).toBe(bal.match.finishCountdown * 2);
  });

  it('ignoriert Custom-Werte in anderen Modi', () => {
    const rules = rulesFor(settings({ mode: 'ffa', melee: false, itemRespawn: 40, timeScale: 2, items: { [ITEMS[0].id]: false } }), bal);
    expect(rules.melee).toBe(true);
    expect(rules.itemRespawn).toBe(bal.items.respawnTime);
    expect(rules.timeLimit(4)).toBe(bal.match.timeLimitByPar['4']);
    expect(rules.items).toHaveLength(ITEMS.length);
  });
});

describe('Kosmetik', () => {
  it('hat in jedem Fach eindeutige Ids und einen freien Standard', () => {
    for (const { slot } of COSMETIC_SLOTS) {
      const list = COSMETICS[slot];
      expect(new Set(list.map((c) => c.id)).size, slot).toBe(list.length);
      expect(list[0].unlock, slot).toBeUndefined();
    }
  });

  it('schaltet über die Bilanz frei', () => {
    const krone = COSMETICS.hat.find((c) => c.id === 'krone')!;
    expect(isUnlocked(krone, EMPTY_STATS)).toBe(false);
    expect(isUnlocked(krone, { ...EMPTY_STATS, wins: 1 })).toBe(true);
    expect(unlockText(krone)).toMatch(/^🔒 1 /);
  });

  it('macht unbekannte Werte zum Standard', () => {
    const clean = cleanCosmetics({ hat: 'krone', face: 'gibtsnicht', clubSkin: 42, extra: 'x' });
    expect(clean.hat).toBe('krone');
    expect(clean.face).toBe(COSMETICS.face[0].id);
    expect(clean.clubSkin).toBe(COSMETICS.clubSkin[0].id);
    expect(Object.keys(clean).sort()).toEqual(COSMETIC_SLOTS.map((s) => s.slot).sort());
    expect(cleanCosmetics(null)).toEqual(cleanCosmetics({}));
  });

  it('hat acht Emotes mit eindeutigen Ids', () => {
    expect(EMOTES).toHaveLength(8);
    expect(new Set(EMOTES.map((e) => e.id)).size).toBe(8);
  });
});
