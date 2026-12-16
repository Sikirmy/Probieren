// Knockout, Nahkampf, Ball-Treffer und Items.
import { beforeAll, describe, expect, it } from 'vitest';
import { ITEMS, cloneBalancing } from '@krawall/shared';
import type { HoleDef } from '@krawall/shared';
import { CRATE_HOVER, ItemSystem } from '../src/sim/ItemSystem';
import { initPhysics } from '../src/sim/physics';
import type { PlayerSim } from '../src/sim/PlayerSim';
import { SimWorld } from '../src/sim/SimWorld';
import { idleIntent } from '../src/sim/types';
import type { PlayerIntent, SimEvent } from '../src/sim/types';
import { DT, flatHole } from './helpers';

beforeAll(() => initPhysics());

/** Welt mit `count` Spielern auf der Testwiese; die Intents lassen sich pro Spieler setzen. */
function world(count: number, overrides: Partial<HoleDef> = {}, seed = 9) {
  const bal = cloneBalancing();
  const sim = new SimWorld(flatHole('fairway', overrides), bal, seed);
  sim.slotCount = count;
  const intents = new Map<string, PlayerIntent>();
  const players: PlayerSim[] = [];
  for (let i = 0; i < count; i++) {
    players.push(sim.addPlayer(`p${i}`, i));
    intents.set(`p${i}`, idleIntent(bal.shot.defaultAngle));
  }
  const events: SimEvent[] = [];
  const tick = () => {
    sim.step(DT, intents);
    events.push(...sim.drainEvents());
    for (const intent of intents.values()) {
      intent.jump = intent.dive = intent.melee = intent.useItem = intent.dropItem = intent.cycleItem = false;
      intent.aimDelta = 0;
      intent.itemSlot = -1;
    }
  };
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) tick();
  };
  /** Spieler an eine Stelle setzen, Blick in Richtung `yaw` (0 = +Z). */
  const put = (player: PlayerSim, x: number, z: number, yaw = 0) => player.teleport(x, sim.groundY(x, z), z, yaw);
  const hits = () => events.filter((e): e is Extract<SimEvent, { type: 'hit' }> => e.type === 'hit');
  return { sim, bal, intents, players, events, tick, run, put, hits };
}

const melee = (target: PlayerSim, sim: SimWorld, ko: 1 | 2 | 3 = 1, dirX = 0, dirZ = 1) =>
  sim.hitPlayer(target, { by: 'x', cause: 'melee', kind: 'melee', ko, dirX, dirZ });

describe('Knockout', () => {
  it('schleudert den Getroffenen als Ragdoll weg; er liegt kurz, steht auf und ist dann 1 s geschützt', () => {
    const { sim, intents, players, run, put, events } = world(1);
    const p = players[0];
    put(p, 0, 50);
    run(0.2);
    expect(melee(p, sim)).toBe('knocked');
    expect(p.mode).toBe('stunned');
    expect(p.koPhase).toBe('fly');
    intents.get('p0')!.moveX = 1; // Stick voll zur Seite – darf nichts bewirken
    // Im Flug, beim Liegen und beim Aufstehen trifft nichts.
    run(0.2);
    expect(melee(p, sim)).toBe('immune');
    for (let i = 0; i < 300 && p.koPhase === 'fly'; i++) run(1 / 60);
    expect(p.koPhase).toBe('lie');
    expect(events.some((e) => e.type === 'koLand')).toBe(true);
    expect(melee(p, sim)).toBe('immune');
    expect(Math.abs(p.pos.x)).toBeLessThan(0.3);
    for (let i = 0; i < 300 && p.mode === 'stunned'; i++) run(1 / 60);
    expect(p.mode).toBe('normal');
    expect(p.invulnerableLeft).toBeGreaterThan(0.9);
    expect(melee(p, sim)).toBe('immune');
    run(1.05);
    expect(Math.abs(p.pos.x)).toBeGreaterThan(1); // jetzt läuft er wieder
    expect(melee(p, sim)).toBe('knocked');
  });

  it('fliegt je nach Stufe rund 5, 15 bzw. 30 m weit in Trefferrichtung', () => {
    const distances = ([1, 2, 3] as const).map((level) => {
      const { sim, players, run, put } = world(1);
      const p = players[0];
      put(p, 0, 50);
      run(0.2);
      melee(p, sim, level);
      for (let i = 0; i < 600 && p.koPhase === 'fly'; i++) run(1 / 60);
      const d = p.pos.z - 50;
      sim.dispose();
      return d;
    });
    expect(distances[0]).toBeGreaterThan(4);
    expect(distances[0]).toBeLessThan(7.5);
    expect(distances[1]).toBeGreaterThan(13);
    expect(distances[1]).toBeLessThan(19);
    expect(distances[2]).toBeGreaterThan(27);
    expect(distances[2]).toBeLessThan(36);
  });

  it('prallt an einer Wand ab', () => {
    const { sim, players, run, put, events } = world(1, { props: [{ type: 'box', x: 0, z: 58, size: [12, 6, 1], surface: 'rock' }] });
    const p = players[0];
    put(p, 0, 50);
    run(0.2);
    melee(p, sim, 3);
    for (let i = 0; i < 600 && p.koPhase === 'fly'; i++) run(1 / 60);
    expect(events.some((e) => e.type === 'koWall')).toBe(true);
    expect(p.pos.z).toBeLessThan(57);
  });

  it('fliegt man ins Wasser, geht es zum Checkpoint – der Ball bleibt liegen', () => {
    const { sim, players, run, put } = world(1, {
      waterLevel: 0,
      base: { height: 1, surface: 'fairway' },
      terrain: [{ op: 'rect', x: 0, z: 80, w: 60, d: 30, h: -3 }],
    });
    const p = players[0];
    put(p, 0, 60);
    run(0.3);
    p.ball.place(2, sim.groundY(2, 58) + 0.2, 58);
    melee(p, sim, 3);
    for (let i = 0; i < 400 && p.mode !== 'respawning'; i++) run(1 / 60);
    expect(p.mode).toBe('respawning');
    run(3);
    expect(p.mode).toBe('normal');
    expect(p.ball.phase).toBe('resting');
    expect(p.ball.pos.x).toBeCloseTo(2, 0);
    expect(p.ball.pos.z).toBeCloseTo(58, 0);
  });

  it('bricht das Aufladen ab, ohne dass ein Schlag zählt', () => {
    const { sim, intents, players, run } = world(1);
    const p = players[0];
    run(0.3);
    intents.get('p0')!.shotHeld = true;
    run(0.5);
    expect(p.charge).not.toBeNull();
    melee(p, sim);
    expect(p.charge).toBeNull();
    intents.get('p0')!.shotHeld = false;
    run(2);
    expect(p.strokes).toBe(0);
  });

  it('trifft keine eingelochten Spieler und prallt an der Käseglocke ab', () => {
    const { sim, players } = world(2);
    players[0].finish(10);
    expect(melee(players[0], sim)).toBe('immune');
    players[1].shieldLeft = 5;
    expect(melee(players[1], sim)).toBe('blocked');
    expect(players[1].mode).toBe('normal');
  });

  it('lässt den Hechtsprung Projektilen und Schüssen ausweichen, aber nicht dem Schläger', () => {
    const { sim, intents, players, run, put } = world(1);
    const p = players[0];
    put(p, 0, 50);
    run(0.2);
    intents.get('p0')!.dive = true;
    run(0.1);
    expect(p.mode).toBe('dive');
    const spec = { by: 'x', cause: 'suchdackel', ko: 2 as const, dirX: 0, dirZ: 1 };
    expect(sim.hitPlayer(p, { ...spec, kind: 'projectile' })).toBe('dodged');
    expect(sim.hitPlayer(p, { ...spec, kind: 'hitscan' })).toBe('dodged');
    expect(sim.hitPlayer(p, { ...spec, kind: 'melee' })).toBe('knocked');
  });
});

describe('Nahkampf', () => {
  it('stunnt Gegner vor dem Golfer in 1,8 m Reichweite und gibt dem Angreifer Tempo', () => {
    const { sim, bal, intents, players, run, put, hits } = world(3);
    const [a, near, far] = players;
    put(a, 0, 50);
    put(near, 0, 51.5);
    put(far, 0, 52.5);
    run(0.2);
    intents.get('p0')!.melee = true;
    run(0.1);
    expect(near.mode).toBe('stunned');
    expect(near.koLevel).toBe(bal.melee.ko);
    expect(far.mode).toBe('normal'); // 2,5 m: ausser Reichweite
    expect(hits().map((h) => [h.playerId, h.by, h.cause, h.result])).toEqual([['p1', 'p0', 'melee', 'knocked']]);
    expect(a.speedMul).toBeCloseTo(1.3);
    // Mit dem Schub läuft der Angreifer 30 % schneller.
    const z0 = a.pos.z;
    intents.get('p0')!.moveY = -1;
    run(1);
    expect(z0 - a.pos.z).toBeGreaterThan(6.8);
    run(1.2);
    expect(a.speedMul).toBe(1);
    sim.dispose();
  });

  it('trifft niemanden hinter dem Rücken und hat 0,6 s Cooldown', () => {
    const { intents, players, run, put, events } = world(2);
    const [a, behind] = players;
    put(a, 0, 50, 0); // schaut nach +Z
    put(behind, 0, 48.6);
    run(0.2);
    intents.get('p0')!.melee = true;
    run(0.1);
    expect(behind.mode).toBe('normal');
    intents.get('p0')!.melee = true; // sofort nochmal: Cooldown läuft
    run(0.1);
    intents.get('p0')!.melee = true;
    run(0.6);
    intents.get('p0')!.melee = true;
    run(0.1);
    expect(events.filter((e) => e.type === 'melee')).toHaveLength(2);
  });

  it('lässt sich abschalten (Lobby-Option)', () => {
    const { sim, intents, players, run, put } = world(2);
    sim.meleeEnabled = false;
    put(players[0], 0, 50);
    put(players[1], 0, 51);
    run(0.2);
    intents.get('p0')!.melee = true;
    run(0.1);
    expect(players[1].mode).toBe('normal');
  });
});

describe('Ball trifft Spieler', () => {
  it('stunnt ab 15 m/s und prallt ab – der eigene Ball und langsame Bälle tun nichts', () => {
    const { sim, players, run, put, hits } = world(2);
    const [shooter, victim] = players;
    put(victim, 0, 30);
    run(0.2);
    // Schneller Ball des anderen fliegt flach auf den Spieler zu.
    shooter.ball.place(0, sim.groundY(0, 20) + 1, 20);
    shooter.ball.launch({ x: 0, y: 1, z: 30 }, 0, shooter.id);
    run(0.6);
    expect(victim.mode).toBe('stunned');
    expect(hits()[0]).toMatchObject({ playerId: 'p1', by: 'p0', cause: 'ball', result: 'knocked' });
    expect(shooter.ball.pos.z).toBeLessThan(31); // abgeprallt statt durchgeflogen
    run(3);

    // Langsamer Ball: kein Stun.
    put(victim, 0, 60);
    run(8);
    const before = hits().length;
    shooter.ball.place(0, sim.groundY(0, 55) + 0.2, 55);
    shooter.ball.launch({ x: 0, y: 0, z: 9 }, 0, shooter.id);
    run(1.5);
    expect(hits().length).toBe(before);

    // Eigener Ball: kein Stun.
    put(shooter, 0, 100);
    run(0.2);
    shooter.ball.place(0, sim.groundY(0, 90) + 1, 90);
    shooter.ball.launch({ x: 0, y: 1, z: 30 }, 0, shooter.id);
    run(0.8);
    expect(shooter.mode).toBe('normal');
  });
});

describe('Inventar und Item-Boxen', () => {
  it('hat für alle 15 Items eine Wirkung', () => {
    const implemented = ITEMS.filter((item) => ItemSystem.implemented(item.id));
    expect(implemented).toHaveLength(ITEMS.length);
    expect(ITEMS.length).toBe(15);
  });

  it('Box platzt beim Durchlaufen, Roulette vergibt das Item, nach 4 s schwebt sie wieder da', () => {
    const { sim, bal, intents, players, run, put, events } = world(1, { itemSpawns: [{ x: 0, z: 30 }] });
    const p = players[0];
    expect(sim.items.crates[0].pos.y).toBeCloseTo(sim.groundY(0, 30) + CRATE_HOVER, 3);
    put(p, 0, 26);
    intents.get('p0')!.moveY = 1;
    run(1);
    // Geplatzt, aber das Roulette dreht noch: noch kein Item, der Slot ist reserviert.
    expect(events.some((e) => e.type === 'crateBreak')).toBe(true);
    expect(sim.items.crates[0].respawnLeft).toBeGreaterThan(bal.items.respawnTime - 1);
    expect(p.roulette).not.toBeNull();
    expect(p.items.filter(Boolean)).toHaveLength(0);
    run(bal.items.rouletteTime);
    expect(p.roulette).toBeNull();
    expect(p.items.filter(Boolean)).toHaveLength(1);
    const pickup = events.find((e) => e.type === 'pickup');
    expect(pickup).toMatchObject({ playerId: 'p0', itemId: p.items[0]!.id });
    // Die Box ist weg: Zurücklaufen bringt nichts.
    intents.get('p0')!.moveY = -1;
    run(0.8);
    expect(p.items.filter(Boolean)).toHaveLength(1);
    // Nach rund 4 s schwebt sie wieder da.
    intents.get('p0')!.moveY = 0;
    expect(bal.items.respawnTime).toBe(4);
    put(p, 0, 30);
    run(bal.items.respawnTime + bal.items.rouletteTime);
    expect(p.items.filter(Boolean)).toHaveLength(2);
    run(bal.items.respawnTime + bal.items.rouletteTime);
    expect(p.items.filter(Boolean)).toHaveLength(3);
    // Alle Slots voll: Die Box bleibt hängen.
    run(bal.items.respawnTime + 0.5);
    expect(p.items.filter(Boolean)).toHaveLength(3);
    expect(sim.items.crates[0].respawnLeft).toBe(0);
  });

  it('legt Boxen-Reihen quer zum Weg aufs Loch; wer durchläuft, bekommt genau eine', () => {
    // Testwiese: Loch liegt in +Z – eine Reihe bei z 40 steht also quer entlang X.
    const { sim, intents, players, run, put } = world(1, { itemSpawns: [], itemRows: [{ x: 0, z: 40, count: 5 }, { x: 10, z: 60, count: 3, angle: 0, spacing: 4 }] });
    const spots = sim.items.crates.map((c) => c.pos);
    expect(spots).toHaveLength(8);
    expect(sim.items.crates.every((c) => c.row)).toBe(true);
    const row = spots.slice(0, 5);
    expect(row.every((s) => Math.abs(s.z - 40) < 1e-6)).toBe(true);
    expect(row.map((s) => s.x).sort((a, b) => a - b)).toEqual([-5.2, -2.6, 0, 2.6, 5.2].map((x) => expect.closeTo(x, 5)));
    // Mit festem Winkel 0° zeigt die Reihe entlang Z, Abstand 4 m.
    const angled = spots.slice(5);
    expect(angled.every((s) => Math.abs(s.x - 10) < 1e-6)).toBe(true);
    expect(angled.map((s) => s.z).sort((a, b) => a - b)).toEqual([56, 60, 64].map((z) => expect.closeTo(z, 5)));
    // Wer durch die Reihe läuft, bekommt genau eine Box.
    put(players[0], 0, 36);
    intents.get('p0')!.moveY = 1;
    run(1.2);
    expect(sim.items.crates.filter((c) => c.respawnLeft > 0)).toHaveLength(1);
  });

  it('wählt, wirft weg und schaltet von selbst auf den nächsten belegten Slot', () => {
    const { sim, intents, players, run } = world(1);
    const p = players[0];
    sim.items.give(p, 'espresso');
    sim.items.give(p, 'kaeseglocke');
    expect(p.selected).toBe(0);
    intents.get('p0')!.itemSlot = 1;
    run(0.05);
    expect(p.selected).toBe(1);
    intents.get('p0')!.dropItem = true;
    run(0.05);
    expect(p.items[1]).toBeNull();
    expect(p.selected).toBe(0);
    intents.get('p0')!.useItem = true;
    run(0.05);
    expect(p.items[0]).toBeNull();
    expect(p.espressoLeft).toBeGreaterThan(9);
    // Leerer Slot: Einsetzen tut nichts.
    intents.get('p0')!.useItem = true;
    run(0.05);
    expect(sim.items.give(p, 'kaeseglocke')).toBe(true);
    sim.items.give(p, 'espresso');
    intents.get('p0')!.cycleItem = true;
    run(0.05);
    expect(p.items[p.selected]!.id).toBe('espresso');
  });

  it('gibt dem Letzten häufiger seltene Items (Rubber-Banding)', () => {
    const { sim, players, put } = world(2);
    const [leader, last] = players;
    leader.ball.place(0, 0.2, 280); // 20 m vor dem Loch
    put(leader, 0, 279);
    const share = (player: PlayerSim, tiers: string[]) => {
      let count = 0;
      for (let i = 0; i < 4000; i++) {
        const id = sim.items.roll(player);
        if (tiers.includes(ITEMS.find((item) => item.id === id)!.tier)) count++;
      }
      return count / 4000;
    };
    const rare = (player: PlayerSim) => share(player, ['rare', 'epic']);
    expect(sim.items.behindFactor(leader)).toBe(0);
    expect(sim.items.behindFactor(last)).toBe(1);
    const leaderShare = rare(leader);
    const lastShare = rare(last);
    // Gewichte je Item (gewöhnlich 16, selten 69, episch 15); die Seltenheit skaliert sie beim Rubber-Banding.
    // Selten + Epic: 72,75 von 96,75 beim Ersten (Gewöhnliches x1,5, Epic x0,25), 171,5 von 187,5 beim Letzten.
    expect(leaderShare).toBeGreaterThan(0.72);
    expect(leaderShare).toBeLessThan(0.79);
    expect(lastShare).toBeGreaterThan(0.89);
    expect(lastShare).toBeLessThan(0.94);
    // Epic: Der Führende sieht fast keine (3,75 von 96,75), der Letzte fast jedes vierte (45 von 187,5).
    expect(share(leader, ['epic'])).toBeLessThan(0.06);
    expect(share(last, ['epic'])).toBeGreaterThan(0.2);
  });

  it('Item-Gewichte: Blitz und Espresso selten, Bauchklatscher, Sniper, Raketen und Cart häufig', () => {
    const { sim, players } = world(1);
    const counts = new Map<string, number>();
    for (let i = 0; i < 6000; i++) {
      const id = sim.items.roll(players[0])!;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    const share = (id: string) => (counts.get(id) ?? 0) / 6000;
    for (const id of ['paparazzo', 'espresso']) expect(share(id), id).toBeLessThan(0.07);
    for (const id of ['bauchklatscher', 'adlerauge', 'knallrohr', 'caddykarre']) expect(share(id), id).toBeGreaterThan(0.075);
  });

  it('legt keine Items aus, wenn alle abgeschaltet sind', () => {
    const { sim, intents, players, run, put } = world(1, { itemSpawns: [{ x: 0, z: 30 }] });
    sim.items.enabled = [];
    put(players[0], 0, 29);
    intents.get('p0')!.moveY = 1;
    run(1);
    expect(players[0].items.filter(Boolean)).toHaveLength(0);
  });
});

describe('Items', () => {
  const useItem = (w: ReturnType<typeof world>, id: string, who = 0) => {
    const player = w.players[who];
    w.sim.items.give(player, id);
    player.selected = player.items.findIndex((item) => item?.id === id);
    w.intents.get(player.id)!.useItem = true;
    w.tick();
    return player;
  };

  it('Doppelter Espresso: 10 s lang 40 % schneller, endet beim Stun', () => {
    const w = world(1);
    w.put(w.players[0], 0, 100);
    w.run(0.2);
    const p = useItem(w, 'espresso');
    expect(p.speedMul).toBeCloseTo(1.4);
    w.intents.get('p0')!.moveY = 1;
    const z0 = p.pos.z;
    w.run(2);
    expect((p.pos.z - z0) / 2).toBeGreaterThan(11);
    expect((p.pos.z - z0) / 2).toBeLessThan(11.95);
    melee(p, w.sim);
    expect(p.speedMul).toBe(1);
    expect(w.events.some((e) => e.type === 'itemUse' && e.itemId === 'espresso')).toBe(true);
  });

  it('Käseglocke: 6 s lang prallt alles ab', () => {
    const w = world(1);
    w.run(0.2);
    const p = useItem(w, 'kaeseglocke');
    expect(p.shieldLeft).toBeCloseTo(6, 0);
    expect(melee(p, w.sim)).toBe('blocked');
    w.run(6.1);
    expect(melee(p, w.sim)).toBe('knocked');
  });

  it('Bauchklatscher: fliegt flach in Zielrichtung und schleudert beim Aufprall alle im Umkreis weg', () => {
    const w = world(4);
    const [p, near, edge, far] = w.players;
    w.put(p, 0, 100, 0);
    w.put(near, 0.5, 122); // direkt am Einschlag (22 m voraus)
    w.put(edge, 5.5, 121); // noch im 7-m-Kreis
    w.put(far, 12, 122); // ausserhalb
    w.run(0.2);
    w.sim.items.give(p, 'bauchklatscher');
    p.selected = p.items.findIndex((item) => item?.id === 'bauchklatscher');
    // Gehalten und nach oben gezogen (volle Weite), dann losgelassen = gezielter Einsatz.
    w.intents.get(p.id)!.aimItem = true;
    w.intents.get(p.id)!.aimPitch = 1;
    w.run(0.5);
    expect(p.itemDist).toBe(1);
    w.intents.get(p.id)!.aimPitch = 0;
    w.intents.get(p.id)!.aimItem = false;
    w.intents.get(p.id)!.useItem = true;
    w.tick();
    expect(p.slamPending).toBe(true);
    let top = 0;
    for (let i = 0; i < 300 && p.slamPending; i++) {
      w.tick();
      top = Math.max(top, p.pos.y);
    }
    expect(p.slamPending).toBe(false);
    expect(top).toBeGreaterThan(5);
    expect(p.pos.z - 100).toBeGreaterThan(18);
    expect(p.pos.z - 100).toBeLessThan(26);
    expect(w.events.some((e) => e.type === 'slam' && e.action === 'impact')).toBe(true);
    expect(near.koPhase).toBe('fly');
    expect(near.koLevel).toBe(3);
    expect(edge.koPhase).toBe('fly');
    expect(far.koPhase).toBeNull();
    expect(p.mode).toBe('normal');
  });

  it('Knallrohr: Rakete fliegt geradeaus, explodiert am Gegner und erwischt auch den daneben', () => {
    const w = world(4);
    const [shooter, front, beside, away] = w.players;
    w.put(shooter, 0, 100, 0);
    w.put(front, 0, 125);
    w.put(beside, 3, 126); // im Explosionskreis (4,5 m)
    w.put(away, 9, 126);
    w.run(0.2);
    useItem(w, 'knallrohr');
    expect(w.sim.items.rockets.length).toBe(1);
    expect(shooter.items[0]?.charges).toBe(1); // 2 Schuss
    w.run(1.2);
    expect(w.sim.items.rockets.length).toBe(0);
    const boom = w.events.find((e) => e.type === 'explosion');
    expect(boom).toBeDefined();
    expect(front.koPhase).toBe('fly');
    expect(front.koLevel).toBe(3); // Volltreffer
    expect(beside.koPhase).toBe('fly');
    expect(beside.koLevel).toBe(2);
    expect(away.koPhase).toBeNull();
    expect(shooter.koPhase).toBeNull();
  });

  it('Knallrohr: lenkt auf den Gegner knapp neben der Linie ein (Volltreffer)', () => {
    const w = world(2);
    const [shooter, target] = w.players;
    w.put(shooter, 0, 100, 0);
    w.put(target, 3.5, 125); // 3,5 m neben der Flugbahn – die Rakete lenkt ein
    w.run(0.2);
    w.sim.items.give(shooter, 'knallrohr');
    shooter.selected = 0;
    const intent = w.intents.get(shooter.id)!;
    intent.aimItem = true; // gehalten = ohne Zielhilfe, geradeaus
    w.run(0.4);
    intent.aimItem = false;
    intent.useItem = true;
    w.tick();
    intent.useItem = false;
    w.run(1.5);
    const boom = w.events.find((e): e is Extract<SimEvent, { type: 'explosion' }> => e.type === 'explosion')!;
    expect(boom).toBeDefined();
    expect(boom.pos.z).toBeLessThan(126); // nicht erst am Ende der Reichweite
    expect(target.koPhase).toBe('fly');
    expect(target.koLevel).toBe(3); // Volltreffer
  });

  it('Knallrohr: fliegt flach übers Gelände, auch wenn man beim Zielen nach oben wischt', () => {
    const w = world(1);
    const p = w.players[0];
    w.put(p, 0, 100, 0);
    w.run(0.2);
    w.sim.items.give(p, 'knallrohr');
    p.selected = 0;
    const intent = w.intents.get(p.id)!;
    intent.aimItem = true;
    intent.aimPitch = 1; // ganz nach oben ziehen
    w.run(0.4);
    intent.aimPitch = 0;
    intent.aimItem = false;
    intent.useItem = true;
    w.tick();
    intent.useItem = false;
    let top = 0;
    for (let i = 0; i < 60; i++) {
      w.tick();
      for (const rocket of w.sim.items.rockets) top = Math.max(top, rocket.pos.y);
    }
    expect(top).toBeGreaterThan(0.5);
    expect(top).toBeLessThan(2.2); // Brusthöhe, nicht in den Himmel
  });

  it('Knallrohr: unter die eigenen Füsse = Raketensprung ohne Knockout', () => {
    const w = world(1);
    const p = w.players[0];
    w.put(p, 0, 100, 0);
    w.run(0.2);
    w.sim.items.give(p, 'knallrohr');
    p.selected = 0;
    w.intents.get(p.id)!.aimItem = true;
    w.intents.get(p.id)!.aimPitch = -1; // ganz nach unten ziehen
    w.run(0.4);
    w.intents.get(p.id)!.aimPitch = 0;
    w.intents.get(p.id)!.aimItem = false;
    w.intents.get(p.id)!.useItem = true;
    w.tick();
    let top = p.pos.y;
    for (let i = 0; i < 60; i++) {
      w.tick();
      top = Math.max(top, p.pos.y);
    }
    expect(w.events.some((e) => e.type === 'explosion')).toBe(true);
    expect(p.koPhase).toBeNull();
    expect(top).toBeGreaterThan(1.8);
  });

  it('Korkenknaller: trifft den Gegner in Zielrichtung auf 60 m, nicht den daneben oder dahinter', () => {
    const w = world(3);
    const [shooter, front, side] = w.players;
    w.put(shooter, 0, 100, 0);
    w.put(front, 6, 150); // 50 m entfernt, 7° neben der Ziellinie: Zielhilfe greift
    w.put(side, 25, 102); // weit ausserhalb des Kegels (85° neben der Blickrichtung)
    w.run(0.2);
    useItem(w, 'korkenknaller');
    expect(front.mode).toBe('stunned');
    expect(front.koLevel).toBe(2);
    expect(side.mode).toBe('normal');
    const tracer = w.events.find((e): e is Extract<SimEvent, { type: 'tracer' }> => e.type === 'tracer')!;
    expect(tracer.hit).toBe(true);
    expect(Math.hypot(tracer.to.x - 6, tracer.to.z - 150)).toBeLessThan(0.5);

    // Zu weit weg: Schuss ins Leere.
    w.run(8);
    w.put(front, 0, 166);
    w.run(0.2);
    useItem(w, 'korkenknaller');
    expect(front.mode).toBe('normal');
  });

  it('Korkenknaller: Deckung schützt', () => {
    const w = world(2, { props: [{ type: 'box', x: 0, z: 110, size: [6, 4, 1], surface: 'rock' }] });
    const [shooter, hidden] = w.players;
    w.put(shooter, 0, 100, 0);
    w.put(hidden, 0, 120);
    w.run(0.2);
    useItem(w, 'korkenknaller');
    expect(hidden.mode).toBe('normal');
    const tracer = w.events.find((e): e is Extract<SimEvent, { type: 'tracer' }> => e.type === 'tracer')!;
    expect(tracer.hit).toBe(false);
    expect(tracer.to.z).toBeLessThan(110);
  });

  it('Suchdackel: ist vorn niemand, erfasst er den nächsten ringsum, warnt ihn und trifft auch um die Ecke', () => {
    const w = world(3);
    const [shooter, target, other] = w.players;
    w.put(shooter, 0, 100, 0); // zielt nach +Z
    w.put(target, 25, 100); // steht genau seitlich
    w.put(other, 0, 70); // hinter dem Schützen, weiter weg
    w.run(0.2);
    useItem(w, 'suchdackel');
    expect(w.sim.items.rockets).toHaveLength(1);
    expect(w.events.find((e) => e.type === 'lockOn')).toMatchObject({ playerId: 'p1', by: 'p0' });
    w.run(0.2);
    expect(target.locked).toBe(true);
    expect(other.locked).toBe(false);
    w.run(4);
    expect(target.mode === 'stunned' || target.stunLeft === 0).toBe(true);
    expect(w.hits()[0]).toMatchObject({ playerId: 'p1', by: 'p0', cause: 'suchdackel', result: 'knocked' });
    expect(w.sim.items.rockets).toHaveLength(0);
    expect(target.locked).toBe(false);
    expect(w.events.find((e) => e.type === 'rocketEnd')).toMatchObject({ reason: 'hit' });
  });

  it('Suchdackel: Hechtsprung im richtigen Moment weicht aus', () => {
    const w = world(2);
    const [shooter, target] = w.players;
    w.put(shooter, 0, 100, 0);
    w.put(target, 0, 130, Math.PI); // schaut dem Dackel entgegen
    w.run(0.2);
    useItem(w, 'suchdackel');
    // Kurz bevor der Dackel da ist, hechtet das Ziel ihm entgegen – unter ihm durch.
    let dived = false;
    for (let i = 0; i < 300 && w.sim.items.rockets.length > 0; i++) {
      const rocket = w.sim.items.rockets[0];
      if (!dived && Math.hypot(rocket.pos.x - target.pos.x, rocket.pos.z - target.pos.z) < 4) {
        w.intents.get('p1')!.dive = true;
        dived = true;
      }
      w.tick();
      // Nach dem Ausweichen hat der Dackel kein Ziel mehr.
      if (w.hits().some((h) => h.result === 'dodged')) break;
    }
    expect(w.hits().map((h) => h.result)).toEqual(['dodged']);
    expect(target.mode).not.toBe('stunned');
    expect(w.sim.items.rockets[0].targetId).toBeNull();
    w.run(0.3);
    expect(target.locked).toBe(false);
    // Ohne Ziel fliegt er geradeaus weiter und verpufft irgendwann.
    w.run(8);
    expect(w.sim.items.rockets).toHaveLength(0);
    expect(w.hits().some((h) => h.result === 'knocked' && h.playerId === 'p1')).toBe(false);
  });

  it('Suchdackel: ohne Ziel in 60 m fliegt er geradeaus und verpufft', () => {
    const w = world(2);
    w.put(w.players[0], 0, 100, 0);
    w.put(w.players[1], 0, 300);
    w.run(0.2);
    useItem(w, 'suchdackel');
    expect(w.sim.items.rockets[0].targetId).toBeNull();
    w.run(9);
    expect(w.sim.items.rockets).toHaveLength(0);
    expect(w.hits()).toHaveLength(0);
  });

  it('Vorschau: zeigt beim Zielen, wen Korkenknaller, Donnerbüchse und Suchdackel treffen würden', () => {
    const w = world(3, { props: [{ type: 'box', x: -10, z: 110, size: [6, 4, 1], surface: 'rock' }] });
    const [aimer, front, behindCover] = w.players;
    w.put(aimer, 0, 100, 0);
    w.put(front, 1, 125);
    w.put(behindCover, -20, 120);
    w.run(0.2);
    w.sim.items.give(aimer, 'korkenknaller');
    // Halten zeigt die Vorschau, setzt aber nichts ein.
    w.intents.get('p0')!.aimItem = true;
    w.tick();
    expect(aimer.aimingItem).toBe(true);
    expect(aimer.items[0]?.id).toBe('korkenknaller');
    let preview = w.sim.items.preview(aimer)!;
    expect(preview).toMatchObject({ shape: 'line', range: 60, targets: ['p1'] });
    // Wer hinter Deckung steht, steht nicht im Visier – die Linie endet an der Deckung.
    aimer.aimYaw = Math.atan2(-20, 20);
    preview = w.sim.items.preview(aimer)!;
    expect(preview.targets).toEqual([]);
    expect(preview.reach).toBeLessThan(15);

    aimer.items[0] = null;
    aimer.aimYaw = 0;
    w.sim.items.give(aimer, 'donnerbuechse');
    preview = w.sim.items.preview(aimer)!;
    expect(preview).toMatchObject({ shape: 'cone', targets: [] }); // 25 m ist zu weit (Reichweite 18 m)
    w.put(front, 1, 110);
    preview = w.sim.items.preview(aimer)!;
    expect(preview.targets).toEqual(['p1']);

    aimer.items[0] = null;
    w.sim.items.give(aimer, 'suchdackel');
    expect(w.sim.items.preview(aimer)).toMatchObject({ shape: 'lock', range: 60, targets: ['p1'] });
    aimer.items[0] = null;
    w.sim.items.give(aimer, 'espresso');
    expect(w.sim.items.preview(aimer)).toMatchObject({ shape: 'self', targets: [] });

    // Loslassen: Zielen endet, nichts ist passiert, solange nicht eingesetzt wurde.
    w.intents.get('p0')!.aimItem = false;
    w.tick();
    expect(aimer.aimingItem).toBe(false);
    expect(aimer.items.map((item) => item?.id)).toEqual(['espresso', undefined, undefined]);
  });

});
