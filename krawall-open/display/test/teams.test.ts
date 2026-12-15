// Meilenstein 7: Modus Teams – Lobby, Wertung und kein Eigenbeschuss.
import { beforeAll, describe, expect, it } from 'vitest';
import { cloneBalancing } from '@krawall/shared';
import { Match } from '../src/game/Match';
import { Roster } from '../src/game/Roster';
import { initPhysics } from '../src/sim/physics';
import { SimWorld } from '../src/sim/SimWorld';
import { flatHole } from './helpers';

beforeAll(() => initPhysics());

function join(roster: Roster, id: string, kind: 'phone' | 'bot' = 'phone') {
  return roster.add(id, kind, 'player', { name: id }, 0);
}

describe('Roster: Teams', () => {
  it('lässt nur den VIP die Einstellungen ändern und prüft die Werte', () => {
    const roster = new Roster();
    join(roster, 'a');
    join(roster, 'b');
    expect(roster.patchSettings('b', { mode: 'teams' })).toBe(false);
    expect(roster.patchSettings('a', { mode: 'teams', teamCount: 7, timeScale: 9, itemRespawn: 3 })).toBe(true);
    expect(roster.settings.mode).toBe('teams');
    expect(roster.settings.teamCount).toBe(2);
    expect(roster.settings.timeScale).toBe(1);
    expect(roster.patchSettings('a', { items: { gibtsnicht: false } })).toBe(false);
  });

  it('verteilt Neue ins kleinste Team und erlaubt den Wechsel nur im Team-Modus', () => {
    const roster = new Roster();
    const a = join(roster, 'a');
    const b = join(roster, 'b');
    const c = join(roster, 'c');
    expect([a.team, b.team, c.team]).toEqual([0, 1, 0]);
    expect(roster.setTeam('c', 1)).toBe(false); // noch Jeder gegen jeden
    roster.patchSettings('a', { mode: 'teams' });
    expect(roster.setTeam('c', 1)).toBe(true);
    expect(roster.setTeam('c', 5)).toBe(false);
    expect(roster.lobbyState().players.map((p) => p.team)).toEqual([0, 1, 1]);
  });

  it('räumt Teams auf, die es nach dem Verkleinern nicht mehr gibt', () => {
    const roster = new Roster();
    for (const id of ['a', 'b', 'c', 'd']) join(roster, id);
    roster.patchSettings('a', { mode: 'teams', teamCount: 4 });
    roster.setTeam('d', 3);
    roster.setTeam('c', 2);
    roster.patchSettings('a', { teamCount: 2 });
    expect(roster.players.every((s) => s.team < 2)).toBe(true);
  });

  it('mischt reihum und setzt Bots zuletzt', () => {
    const roster = new Roster();
    for (const id of ['a', 'b', 'c']) join(roster, id);
    join(roster, 'bot-1', 'bot');
    roster.patchSettings('a', { mode: 'teams' });
    roster.shuffleTeams(() => 0);
    const sizes = [0, 0];
    for (const s of roster.players) sizes[s.team]++;
    expect(sizes).toEqual([2, 2]);
    expect(roster.get('bot-1')?.team).toBe(1);
  });
});

describe('Match: Teamwertung', () => {
  it('zählt die Punkte aller Mitglieder fürs Team und kürt alle Mitglieder des Siegerteams', () => {
    const bal = cloneBalancing();
    const teams = new Map([
      ['a', 0],
      ['b', 1],
      ['c', 1],
    ]);
    const match = new Match(bal, ['h1'], { teams });
    match.beginHole(4, 240, ['a', 'b', 'c']);
    for (let i = 0; i < Math.round(3.1 * 60); i++) match.update(1 / 60);
    match.playerHoled('a', 4); // 100 + 5
    match.playerHoled('b', 5); // 75
    match.playerHoled('c', 6); // 60
    expect(match.teamStandings().map((t) => [t.team, t.total])).toEqual([
      [1, 135],
      [0, 105],
    ]);
    expect(match.winnerTeams()).toEqual([1]);
    expect(match.winners().sort()).toEqual(['b', 'c']);
  });
});

describe('Sim: Eigenbeschuss', () => {
  const hit = (sim: SimWorld, by: string, target: string) =>
    sim.hitPlayer(sim.players.find((p) => p.id === target)!, { by, cause: 'melee', kind: 'melee', ko: 1, dirX: 0, dirZ: 1 });

  it('lässt Mitspieler ohne Eigenbeschuss abprallen, Gegner nicht', () => {
    const sim = new SimWorld(flatHole('fairway'), cloneBalancing(), 3);
    sim.slotCount = 3;
    for (let i = 0; i < 3; i++) sim.addPlayer(`p${i}`, i);
    sim.teamOf.set('p0', 0).set('p1', 0).set('p2', 1);
    sim.friendlyFire = false;
    expect(hit(sim, 'p0', 'p1')).toBe('immune');
    expect(hit(sim, 'p0', 'p2')).not.toBe('immune');
    sim.friendlyFire = true;
    expect(hit(sim, 'p2', 'p0')).not.toBe('immune');
    expect(hit(sim, 'p0', 'p1')).not.toBe('immune'); // p0 fliegt schon und wäre gerade nicht treffbar
  });
});
