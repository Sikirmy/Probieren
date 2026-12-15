import { describe, expect, it } from 'vitest';
import { MAX_PLAYERS, PLAYER_COLORS } from '@krawall/shared';
import { Roster, VIP_GRACE_MS, cleanName } from '../src/game/Roster';
import { rankOrder } from '../src/game/ranking';

function join(roster: Roster, id: string, color = 0, now = 0) {
  return roster.add(id, 'phone', 'player', { name: id, color, character: 'rita' }, now);
}

describe('Roster: Plätze', () => {
  it('macht den ersten Handy-Spieler zum VIP', () => {
    const roster = new Roster();
    join(roster, 'a');
    join(roster, 'b');
    expect(roster.vipId).toBe('a');
    expect(roster.lobbyState().players.map((p) => p.isVip)).toEqual([true, false]);
  });

  it('vergibt jede Farbe unter Spielern nur einmal', () => {
    const roster = new Roster();
    for (let i = 0; i < MAX_PLAYERS; i++) join(roster, `p${i}`, 3);
    const colors = roster.players.map((s) => s.color);
    expect(new Set(colors).size).toBe(MAX_PLAYERS);
    expect(colors[0]).toBe(3);
    expect(colors[1]).toBe(4);
  });

  it('macht den neunten Spieler zum Zuschauer und lässt ihn nachrücken', () => {
    const roster = new Roster();
    for (let i = 0; i < MAX_PLAYERS; i++) join(roster, `p${i}`, i);
    const ninth = join(roster, 'neun', 2);
    expect(ninth.role).toBe('spectator');
    expect(roster.promote(0)).toEqual([]);

    roster.remove('p2', 0);
    expect(roster.promote(0)).toEqual([ninth]);
    expect(ninth.role).toBe('player');
    expect(ninth.color).toBe(2); // die frei gewordene Farbe
    expect(ninth.ready).toBe(false);
  });

  it('lässt getrennte Zuschauer nicht nachrücken', () => {
    const roster = new Roster();
    const late = roster.add('spaet', 'phone', 'spectator', { name: 'Spät' }, 0);
    roster.setConnected('spaet', false, 0);
    expect(roster.promote(0)).toEqual([]);
    roster.setConnected('spaet', true, 0);
    expect(roster.promote(0)).toEqual([late]);
    expect(roster.vipId).toBe('spaet');
  });

  it('säubert Namen und fällt auf einen Standard zurück', () => {
    expect(cleanName('  Simi\u0007  ')).toBe('Simi');
    expect(cleanName('x'.repeat(40))).toHaveLength(14);
    expect(cleanName('')).toBe('Spieler');
    expect(cleanName(42)).toBe('Spieler');
    const roster = new Roster();
    const seat = roster.add('a', 'phone', 'player', { name: '<b>Hi</b>', color: 99, character: 'gibtsnicht' }, 0);
    expect(seat.name).toBe('<b>Hi</b>'); // bleibt Text; das HUD setzt ihn nie als HTML ein
    expect(seat.color).toBe(0);
    expect(seat.character).toBe(0);
  });
});

describe('Roster: Profil und Bereit', () => {
  it('lehnt eine vergebene Farbe ab und nimmt eine freie an', () => {
    const roster = new Roster();
    join(roster, 'a', 0);
    join(roster, 'b', 1);
    expect(roster.setProfile('b', { color: 0 }, true)).toBe(false);
    expect(roster.get('b')!.color).toBe(1);
    expect(roster.setProfile('b', { color: 5, character: 'wanda' }, true)).toBe(true);
    expect(roster.get('b')!.color).toBe(5);
    expect(roster.get('b')!.character).toBe(7);
  });

  it('ändert während einer Runde nur den Namen', () => {
    const roster = new Roster();
    join(roster, 'a', 0);
    expect(roster.setProfile('a', { name: 'Neu', color: 4, character: 'bernd' }, false)).toBe(true);
    expect(roster.get('a')).toMatchObject({ name: 'Neu', color: 0, character: 0 });
  });

  it('startet erst, wenn alle verbundenen Spieler bereit sind', () => {
    const roster = new Roster();
    expect(roster.canStart).toBe(false);
    join(roster, 'a');
    join(roster, 'b');
    roster.setReady('a', true);
    expect(roster.canStart).toBe(false);
    roster.setReady('b', true);
    expect(roster.canStart).toBe(true);

    // Ein getrenntes Handy hält die anderen nicht auf.
    roster.setReady('b', false);
    roster.setConnected('b', false, 0);
    expect(roster.canStart).toBe(true);
    roster.setConnected('a', false, 0);
    expect(roster.canStart).toBe(false);
  });

  it('behandelt Tastatur und Bots als immer bereit', () => {
    const roster = new Roster();
    roster.add('tastatur', 'keyboard', 'player', { name: 'Tastatur' }, 0);
    roster.add('gast-1', 'bot', 'player', { name: 'Gast' }, 0);
    expect(roster.canStart).toBe(true);
    expect(roster.vipId).toBeNull();
    roster.resetReady();
    expect(roster.canStart).toBe(true);
    expect(roster.lobbyState().players[1].isBot).toBe(true);
  });

  it('setzt nach einer Runde den Bereit-Status der Handys zurück', () => {
    const roster = new Roster();
    join(roster, 'a');
    roster.setReady('a', true);
    roster.resetReady();
    expect(roster.get('a')!.ready).toBe(false);
  });
});

describe('Roster: VIP', () => {
  it('gibt den VIP weiter, wenn er den Raum verlässt', () => {
    const roster = new Roster();
    join(roster, 'a');
    join(roster, 'b');
    roster.remove('a', 0);
    expect(roster.vipId).toBe('b');
    roster.remove('b', 0);
    expect(roster.vipId).toBeNull();
  });

  it('wartet kurz, bevor ein getrennter VIP abgelöst wird', () => {
    const roster = new Roster();
    join(roster, 'a');
    join(roster, 'b');
    roster.setConnected('a', false, 1000);
    expect(roster.vipId).toBe('a');
    expect(roster.updateVip(1000 + VIP_GRACE_MS - 1)).toBe(false);
    expect(roster.updateVip(1000 + VIP_GRACE_MS)).toBe(true);
    expect(roster.vipId).toBe('b');
    // Der alte VIP kommt zurück: Der neue behält das Amt.
    roster.setConnected('a', true, 20000);
    expect(roster.vipId).toBe('b');
  });

  it('lässt den VIP im Amt, wenn niemand übernehmen kann', () => {
    const roster = new Roster();
    join(roster, 'a');
    roster.setConnected('a', false, 0);
    roster.updateVip(VIP_GRACE_MS * 3);
    expect(roster.vipId).toBe('a');
  });

  it('nimmt Einstellungen nur vom VIP und nur gültige Werte', () => {
    const roster = new Roster();
    join(roster, 'a');
    join(roster, 'b');
    expect(roster.patchSettings('b', { shadows: false })).toBe(false);
    expect(roster.patchSettings('a', { shadows: 'nein' })).toBe(false);
    expect(roster.patchSettings('a', null)).toBe(false);
    expect(roster.patchSettings('a', { shadows: false })).toBe(true);
    expect(roster.settings.shadows).toBe(false);
    // Lochzahl: nur 3, 6, 9 oder 18.
    expect(roster.patchSettings('a', { holes: 5 })).toBe(false);
    expect(roster.patchSettings('a', { holes: 9 })).toBe(true);
    expect(roster.settings.holes).toBe(9);
    expect(roster.patchSettings('a', { holes: 9 })).toBe(false);
    // Kurs: nur bekannte Kurse und die Tour.
    expect(roster.patchSettings('a', { courseId: 'mond' })).toBe(false);
    expect(roster.patchSettings('a', { courseId: 'wueste' })).toBe(true);
    expect(roster.patchSettings('a', { courseId: 'tour' })).toBe(true);
    expect(roster.settings.courseId).toBe('tour');
  });

  it('zählt die Bots in den Einstellungen mit', () => {
    const roster = new Roster();
    join(roster, 'a');
    roster.add('bot-1', 'bot', 'player', { name: 'Robo' }, 0);
    roster.add('bot-2', 'bot', 'player', { name: 'Blech' }, 0);
    expect(roster.settings.bots).toBe(2);
    expect(roster.lobbyState().players.filter((p) => p.isBot)).toHaveLength(2);
    roster.remove('bot-1', 0);
    expect(roster.settings.bots).toBe(1);
    expect(roster.bots.map((s) => s.id)).toEqual(['bot-2']);
  });

  it('vergisst nach einem Server-Neustart alle Handys, aber nicht die Tastatur', () => {
    const roster = new Roster();
    join(roster, 'a');
    roster.add('tastatur', 'keyboard', 'player', { name: 'Tastatur' }, 0);
    expect(roster.removePhones(0).map((s) => s.id)).toEqual(['a']);
    expect(roster.seats.map((s) => s.id)).toEqual(['tastatur']);
    expect(roster.vipId).toBeNull();
  });
});

describe('Roster: Display neu geladen', () => {
  it('sortiert Plätze nach Beitritts-Nummer, egal in welcher Reihenfolge sich die Handys vorstellen', () => {
    const roster = new Roster();
    const a = roster.ticket();
    const b = roster.ticket();
    const c = roster.ticket();
    roster.add('c', 'phone', 'player', { name: 'c' }, 0, c);
    roster.add('a', 'phone', 'player', { name: 'a' }, 0, a);
    roster.add('b', 'phone', 'player', { name: 'b' }, 0, b);
    expect(roster.seats.map((s) => s.id)).toEqual(['a', 'b', 'c']);
    // Ohne Nummer (Tastatur, Bots) kommt ein Platz ans Ende.
    roster.add('gast-1', 'bot', 'player', { name: 'Gast' }, 0);
    expect(roster.seats.map((s) => s.id)).toEqual(['a', 'b', 'c', 'gast-1']);
  });

  it('gibt dem bisherigen VIP sein Amt zurück, auch wenn sich ein anderer zuerst meldet', () => {
    const roster = new Roster();
    roster.formerVip = 'b';
    roster.add('c', 'phone', 'player', { name: 'c' }, 0, 3);
    expect(roster.vipId).toBe('c');
    roster.add('b', 'phone', 'player', { name: 'b' }, 0, 2);
    expect(roster.vipId).toBe('b');
    // Nur einmal: Ein späterer Wechsel bleibt bestehen.
    roster.remove('b', 0);
    expect(roster.vipId).toBe('c');
    roster.add('b', 'phone', 'player', { name: 'b' }, 0, 2);
    expect(roster.vipId).toBe('c');
  });
});

describe('Rangfolge', () => {
  it('reiht Eingelochte nach Zeit, den Rest nach Distanz zum Loch', () => {
    const order = rankOrder([
      { id: 'weit', holedAt: null, strokes: 1, dist: 80 },
      { id: 'zweiter', holedAt: 50, strokes: 3, dist: 0 },
      { id: 'nah', holedAt: null, strokes: 4, dist: 12 },
      { id: 'erster', holedAt: 41, strokes: 5, dist: 0 },
    ]);
    expect(order.map((e) => e.id)).toEqual(['erster', 'zweiter', 'nah', 'weit']);
  });

  it('kennt alle Spielerfarben', () => {
    expect(PLAYER_COLORS).toHaveLength(MAX_PLAYERS);
  });
});
