// Items aus Meilenstein 6: Golfcart, Minen, Luftschlag, Schrot, Düsen-Driver, Frost, Riese, Blitz,
// Unsichtbarkeit, Präzisionsschuss, Gewitterwolke – und Wind.
import { beforeAll, describe, expect, it } from 'vitest';
import { cloneBalancing } from '@krawall/shared';
import type { HoleDef } from '@krawall/shared';
import { initPhysics } from '../src/sim/physics';
import type { PlayerSim } from '../src/sim/PlayerSim';
import { SimWorld } from '../src/sim/SimWorld';
import { idleIntent } from '../src/sim/types';
import type { PlayerIntent, SimEvent } from '../src/sim/types';
import { DT, flatHole } from './helpers';

beforeAll(() => initPhysics());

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
      intent.jump = intent.dive = intent.melee = intent.useItem = intent.dropItem = intent.cycleItem = intent.interact = false;
      intent.itemTarget = null;
      intent.aimDelta = 0;
      intent.itemSlot = -1;
    }
  };
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) tick();
  };
  const put = (player: PlayerSim, x: number, z: number, yaw = 0) => {
    player.teleport(x, sim.groundY(x, z), z, yaw);
    player.aimYaw = player.prevAimYaw = yaw;
  };
  const use = (id: string, who = 0, target: { x: number; z: number } | null = null) => {
    const player = players[who];
    sim.items.give(player, id);
    player.selected = player.items.findIndex((item) => item?.id === id);
    const intent = intents.get(player.id)!;
    intent.useItem = true;
    intent.itemTarget = target;
    tick();
    return player;
  };
  const of = <T extends SimEvent['type']>(type: T) => events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
  return { sim, bal, intents, players, events, tick, run, put, use, of };
}

/** Teich quer über die Wiese bei z = 150 (Wasserspiegel 0, Grund 2 m tiefer). */
const pond: Partial<HoleDef> = {
  waterLevel: 0,
  terrain: [
    { op: 'rect', x: 0, z: 150, w: 60, d: 20, h: -2, surface: 'sand' },
    { op: 'ellipse', x: 0, z: 300, rx: 12, rz: 12, surface: 'green' },
  ],
};

describe('Caddy-Karre', () => {
  it('stellt ein Cart hin, setzt den Spieler ans Steuer und fährt mit Gas', () => {
    const w = world(1);
    const p = w.players[0];
    w.put(p, 0, 40);
    w.run(0.3);
    w.use('caddykarre');
    expect(w.sim.carts.carts).toHaveLength(1);
    expect(p.mode).toBe('driving');
    const z0 = p.pos.z;
    w.intents.get('p0')!.gas = true;
    w.run(3);
    expect(p.pos.z - z0).toBeGreaterThan(18);
    expect(w.sim.interactKind(p)).toBe('cartExit');
    // Lenken nach rechts dreht das Cart.
    w.intents.get('p0')!.moveX = 1;
    const yaw0 = w.sim.carts.carts[0].yaw;
    w.run(1);
    expect(Math.abs(w.sim.carts.carts[0].yaw - yaw0)).toBeGreaterThan(0.5);
  });

  it('rammt Fussgänger, lässt Mitfahrer einsteigen und alle wieder aussteigen', () => {
    const w = world(3);
    const [driver, victim, friend] = w.players;
    w.put(driver, 0, 40);
    w.put(victim, 0.3, 75);
    w.put(friend, 2, 41);
    w.run(0.3);
    w.use('caddykarre');
    // Der Freund steigt hinten ein.
    expect(w.sim.interactKind(friend)).toBe('cartEnter');
    w.intents.get('p2')!.interact = true;
    w.tick();
    expect(friend.mode).toBe('passenger');
    w.intents.get('p0')!.gas = true;
    w.run(4);
    const hit = w.of('hit').find((e) => e.playerId === 'p1');
    expect(hit).toMatchObject({ cause: 'caddykarre', by: 'p0', result: 'stunned' });
    expect(Math.abs(friend.pos.z - driver.pos.z)).toBeLessThan(3);
    w.intents.get('p0')!.gas = false;
    w.run(2);
    w.intents.get('p0')!.interact = true;
    w.intents.get('p2')!.interact = true;
    w.tick();
    expect(driver.mode).toBe('normal');
    expect(friend.mode).toBe('normal');
    expect(w.sim.carts.carts[0].seats.every((s) => s === null)).toBe(true);
  });

  it('verschwindet nach 45 s und versinkt im Wasser samt Insassen', () => {
    const w = world(1, pond);
    const p = w.players[0];
    w.put(p, 0, 120);
    w.run(0.3);
    w.use('caddykarre');
    w.intents.get('p0')!.gas = true;
    w.run(4);
    expect(w.sim.carts.carts).toHaveLength(0);
    expect(w.of('cart').some((e) => e.action === 'sink')).toBe(true);
    expect(w.of('hazard')[0]).toMatchObject({ playerId: 'p0', reason: 'water', who: 'player' });
  });

  it('ist nach der Lebenszeit weg', () => {
    const w = world(1);
    w.put(w.players[0], 0, 40);
    w.run(0.3);
    w.use('caddykarre');
    w.run(46);
    expect(w.sim.carts.carts).toHaveLength(0);
    expect(w.players[0].mode).toBe('normal');
  });
});

describe('Maulwurfshügel', () => {
  it('drei Minen; wer läuft, löst aus – wer schleicht, nicht und kann entschärfen', () => {
    const w = world(2);
    const [miner, walker] = w.players;
    w.put(miner, 0, 60, Math.PI);
    w.put(walker, 10, 40);
    w.run(0.3);
    w.use('maulwurfshuegel');
    expect(miner.items[0]?.charges).toBe(2);
    const mine = w.sim.items.mines[0];
    expect(mine).toBeDefined();
    w.run(1.2);
    expect(w.of('mine').some((e) => e.action === 'armed')).toBe(true);
    // Schleichend darüber: nichts passiert, E entschärft.
    w.put(walker, mine.pos.x, mine.pos.z - 0.5);
    w.intents.get('p1')!.sneak = true;
    w.run(0.5);
    expect(w.sim.items.mines).toHaveLength(1);
    expect(w.sim.interactKind(walker)).toBe('defuse');
    w.intents.get('p1')!.interact = true;
    w.tick();
    expect(w.sim.items.mines).toHaveLength(0);
    // Nächste Mine: normal darüberlaufen.
    w.intents.get('p1')!.sneak = false;
    w.put(walker, 10, 40);
    w.put(miner, 0, 60, Math.PI);
    w.run(0.2);
    w.intents.get('p0')!.useItem = true;
    w.tick();
    w.run(1.2);
    w.put(miner, 15, 60);
    const next = w.sim.items.mines[0];
    w.put(walker, next.pos.x, next.pos.z - 2);
    w.intents.get('p1')!.moveY = 1;
    w.run(1);
    expect(walker.mode).toBe('stunned');
    expect(w.of('hit').some((e) => e.cause === 'maulwurfshuegel' && e.playerId === 'p1')).toBe(true);
  });
});

describe('Angriffe', () => {
  it('Himmelspost: warnt 2,5 s und trifft dann alle im Umkreis von 8 m', () => {
    const w = world(3);
    const [caller, a, b] = w.players;
    w.put(caller, 0, 40);
    w.put(a, 3, 140);
    w.put(b, 0, 160);
    w.run(0.3);
    w.use('himmelspost', 0, { x: 0, z: 140 });
    expect(w.of('strike')[0]).toMatchObject({ action: 'warn' });
    w.run(2);
    expect(a.mode).toBe('normal');
    w.run(0.7);
    expect(a.mode).toBe('stunned');
    expect(b.mode).toBe('normal');
  });

  it('Donnerbüchse: zwei Schüsse, trifft im Kegel und stösst den Schützen zurück', () => {
    const w = world(3);
    const [shooter, front, side] = w.players;
    w.put(shooter, 0, 100);
    w.put(front, 2, 112);
    w.put(side, 12, 104);
    w.run(0.3);
    w.use('donnerbuechse');
    expect(front.mode).toBe('stunned');
    expect(side.mode).toBe('normal');
    expect(shooter.items[0]?.charges).toBe(1);
    w.run(0.5);
    expect(shooter.pos.z).toBeLessThan(98);
  });

  it('Düsen-Driver: der nächste Schlag fliegt deutlich weiter', () => {
    const measure = (boost: boolean) => {
      const w = world(1);
      const p = w.players[0];
      w.run(0.3);
      if (boost) w.use('duesendriver');
      w.intents.get('p0')!.shotHeld = true;
      w.run(0.6);
      w.intents.get('p0')!.shotHeld = false;
      w.run(0.1);
      const shot = w.of('shot')[0];
      expect(shot.boosted).toBe(boost);
      w.run(3);
      return Math.hypot(p.ball.pos.x, p.ball.pos.z);
    };
    const normal = measure(false);
    const boosted = measure(true);
    expect(boosted).toBeGreaterThan(normal * 1.4);
  });

  it('Frostbeule: friert Gegner und Bälle ein und macht Wasser begehbar', () => {
    const w = world(2, pond);
    const [thrower, target] = w.players;
    w.put(thrower, 0, 100);
    const range = w.sim.items.throwRange({ throwSpeed: 17, throwAngleDeg: 32 });
    w.put(target, 0, 100 + range - 1);
    w.run(0.3);
    w.use('frostbeule');
    w.run(2);
    expect(target.mode).toBe('frozen');
    w.run(2.5);
    expect(target.mode).toBe('normal');

    // Ins Wasser geworfen: Eisplatte, darauf kann man stehen.
    w.put(thrower, 0, 150 - range);
    w.run(0.3);
    w.use('frostbeule');
    w.run(2.5);
    const frost = w.of('frost').at(-1)!;
    expect(frost.water).toBe(true);
    expect(w.sim.isWaterFrozenAt(0, 150)).toBe(true);
    w.put(target, frost.pos.x, frost.pos.z);
    w.run(1);
    expect(target.mode).toBe('normal');
    w.run(8);
    expect(w.sim.isWaterFrozenAt(frost.pos.x, frost.pos.z)).toBe(false);
  });

  it('Frostbeule: eingefrorene Bälle bleiben liegen', () => {
    const w = world(2);
    const [thrower, other] = w.players;
    w.put(thrower, 0, 100);
    w.put(other, 15, 60);
    const range = w.sim.items.throwRange({ throwSpeed: 17, throwAngleDeg: 32 });
    other.ball.place(0, 0.2, 100 + range);
    w.run(0.3);
    w.use('frostbeule');
    w.run(1.9);
    expect(other.ball.phase).toBe('frozen');
    w.run(4);
    expect(other.ball.phase).toBe('resting');
  });

  it('Paparazzo: blendet im Kegel, die Käseglocke schützt', () => {
    const w = world(3);
    const [flasher, a, b] = w.players;
    w.put(flasher, 0, 100);
    w.put(a, 1, 108);
    w.put(b, -1, 108);
    w.run(0.3);
    b.shieldLeft = 5;
    w.use('paparazzo');
    expect(a.blindLeft).toBeCloseTo(3, 1);
    expect(b.blindLeft).toBe(0);
  });

  it('Nebelkerze: unsichtbare Spieler werden nicht anvisiert, ein eigener Angriff beendet sie', () => {
    const w = world(2);
    const [ghost, hunter] = w.players;
    w.put(hunter, 0, 100);
    w.put(ghost, 0, 120, Math.PI);
    w.run(0.3);
    w.use('nebelkerze');
    expect(ghost.hidden).toBe(true);
    w.use('korkenknaller', 1);
    expect(ghost.mode).toBe('normal');
    expect(w.sim.items.nearestOpponent(hunter, 60)).toBeNull();
    w.intents.get('p0')!.melee = true;
    w.tick();
    expect(ghost.hidden).toBe(false);
  });

  it('Adlerauge: trifft auf 120 m und schleudert hoch', () => {
    const w = world(2);
    const [sniper, target] = w.players;
    w.put(sniper, 0, 40);
    w.put(target, 1, 160);
    w.run(0.3);
    w.use('adlerauge');
    expect(target.mode).toBe('stunned');
    w.run(0.3);
    expect(target.pos.y).toBeGreaterThan(1);
  });

  it('XXL-Brezel: der Riese schubst Gegner weg', () => {
    const w = world(2);
    const [giant, other] = w.players;
    w.put(giant, 0, 100);
    w.put(other, 0, 104);
    w.run(0.3);
    w.use('xxlbrezel');
    w.run(0.6);
    expect(giant.giantScale).toBeGreaterThan(2);
    w.intents.get('p0')!.moveY = 1;
    w.run(1);
    expect(w.of('shove').some((e) => e.playerId === 'p1')).toBe(true);
    expect(other.pos.z).toBeGreaterThan(106);
  });

  it('Miesepeter-Wolke: zieht zum Gegner und blitzt ihn an', () => {
    const w = world(2);
    const [caster, victim] = w.players;
    w.put(caster, 0, 40);
    w.put(victim, 0, 100);
    w.run(0.3);
    w.use('miesepeterwolke', 0, { x: 4, z: 100 });
    w.run(3.2);
    expect(w.of('bolt').length).toBeGreaterThan(0);
    expect(w.of('hit').some((e) => e.cause === 'miesepeterwolke' && e.playerId === 'p1')).toBe(true);
  });
});

describe('Wind', () => {
  it('trägt fliegende Bälle in Windrichtung', () => {
    const fly = (strength: number) => {
      const w = world(1);
      w.sim.wind = { dir: Math.PI / 2, strength };
      w.run(0.3);
      w.intents.get('p0')!.shotHeld = true;
      w.run(0.6);
      w.intents.get('p0')!.shotHeld = false;
      w.run(4);
      return w.players[0].ball.pos.x;
    };
    expect(fly(3) - fly(0)).toBeGreaterThan(3);
  });
});
