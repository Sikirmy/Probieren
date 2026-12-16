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
      intent.aimPitch = 0;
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
  /** Item geben und antippen (sofort einsetzen, mit Zielhilfe). */
  const use = (id: string, who = 0) => {
    const player = players[who];
    sim.items.give(player, id);
    player.selected = player.items.findIndex((item) => item?.id === id);
    intents.get(player.id)!.useItem = true;
    tick();
    return player;
  };
  /** Item halten (zielen) – `each` läuft vor jedem Schritt –, dann loslassen. */
  const aimAndRelease = (id: string, seconds: number, who = 0, each: (intent: PlayerIntent) => void = () => {}) => {
    const player = players[who];
    if (!player.items.some((item) => item?.id === id)) sim.items.give(player, id);
    player.selected = player.items.findIndex((item) => item?.id === id);
    const intent = intents.get(player.id)!;
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      intent.aimItem = true;
      each(intent);
      tick();
    }
    intent.aimItem = false;
    intent.useItem = true;
    tick();
    return player;
  };
  const of = <T extends SimEvent['type']>(type: T) => events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
  return { sim, bal, intents, players, events, tick, run, put, use, aimAndRelease, of };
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
    expect(hit).toMatchObject({ cause: 'caddykarre', by: 'p0', result: 'knocked' });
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

describe('Angriffe', () => {
  it('Himmelspost: warnt 2,5 s und trifft dann alle im Umkreis von 8 m', () => {
    const w = world(3);
    const [caller, a, b] = w.players;
    w.put(caller, 0, 40);
    w.put(a, 3, 140);
    w.put(b, 0, 160);
    w.run(0.3);
    // Antippen: Zielhilfe auf den nächsten Gegner vor einem (a); b steht 20 m dahinter, ausserhalb.
    w.use('himmelspost');
    expect(w.of('strike')[0]).toMatchObject({ action: 'warn' });
    w.run(2);
    expect(a.mode).toBe('normal');
    w.run(0.7);
    expect(a.mode).toBe('stunned');
    expect(b.mode).toBe('normal');
  });

  it('Donnerbüchse: zwei Schüsse, breiter Kegel bis 12 m, je näher desto weiter, Rückstoss schiebt zurück', () => {
    const w = world(4);
    const [shooter, near, far, side] = w.players;
    w.put(shooter, 0, 100);
    w.put(near, 1, 103);
    w.put(far, 0, 110);
    w.put(side, 12, 102);
    w.run(0.3);
    w.use('donnerbuechse');
    expect(near.mode).toBe('stunned');
    expect(near.koLevel).toBe(3);
    expect(far.mode).toBe('stunned');
    expect(far.koLevel).toBeLessThan(3);
    expect(side.mode).toBe('normal');
    expect(shooter.items[0]?.charges).toBe(1);
    expect(w.of('blastCone')[0]).toMatchObject({ hits: 2, air: false });
    w.run(0.6);
    expect(shooter.pos.z).toBeLessThan(98.5);
  });

  it('Donnerbüchse: zu weit weg trifft nicht, in der Luft ist der Rückstoss ein Sprung-Boost', () => {
    const w = world(2);
    const [shooter, far] = w.players;
    w.put(shooter, 0, 100);
    w.put(far, 0, 121);
    w.run(0.3);
    w.intents.get('p0')!.jump = true;
    w.run(0.25);
    const vy = shooter.vel.y;
    w.use('donnerbuechse');
    expect(far.mode).toBe('normal');
    expect(w.of('blastCone')[0]).toMatchObject({ hits: 0, air: true });
    expect(shooter.vel.y).toBeGreaterThan(vy + 8);
    let top = 0;
    for (let i = 0; i < 120; i++) {
      w.tick();
      top = Math.max(top, shooter.pos.y);
    }
    expect(top).toBeGreaterThan(3);
  });

  it('Feuerschläger: der nächste Schlag ist ein Feuerball und fliegt deutlich weiter', () => {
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

  it('Feuerschläger: Der Feuerball explodiert beim Aufprall und schleudert Gegner weg', () => {
    const w = world(2);
    const [p, victim] = w.players;
    w.run(0.3);
    w.use('duesendriver');
    expect(p.fireClubLeft).toBeGreaterThan(11);
    w.intents.get('p0')!.shotHeld = true;
    w.run(0.5);
    w.intents.get('p0')!.shotHeld = false;
    w.tick();
    expect(p.ball.fireball).not.toBeNull();
    // Der Gegner wartet dort, wo der Ball zum ersten Mal aufsetzt.
    let landed = false;
    for (let i = 0; i < 400 && !landed; i++) {
      const before = p.ball.fireball;
      w.tick();
      if (before && p.ball.fireball === null) landed = true;
      else if (p.ball.vel.y < 0 && p.ball.pos.y < 3) w.put(victim, p.ball.pos.x, p.ball.pos.z + 1);
    }
    expect(landed).toBe(true);
    const boom = w.of('explosion').find((e) => e.fire);
    expect(boom).toBeDefined();
    expect(boom!.victims).toContain('p1');
  });

  it('Feuerschläger: brennender Schläger reicht weiter und schleudert weiter', () => {
    const w = world(2);
    const [p, victim] = w.players;
    w.put(p, 0, 100);
    w.put(victim, 0, 102.4); // ausserhalb der normalen Reichweite (1,8 m)
    w.run(0.3);
    w.intents.get('p0')!.melee = true;
    w.tick();
    expect(victim.mode).toBe('normal');
    w.use('duesendriver');
    w.run(0.8);
    w.intents.get('p0')!.melee = true;
    w.tick();
    expect(victim.koPhase).toBe('fly');
    expect(victim.koLevel).toBe(3);
    expect(w.of('melee').some((e) => e.fire)).toBe(true);
  });

  it('Paparazzo: blitzt bis 25 m weit', () => {
    const w = world(2);
    const [flasher, far] = w.players;
    w.put(flasher, 0, 100);
    w.put(far, 0, 122);
    w.run(0.3);
    w.use('paparazzo');
    expect(far.blindLeft).toBeGreaterThan(2);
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

  it('Adlerauge: Antippen und zu frühes Loslassen feuern nicht und kosten keine Munition', () => {
    const w = world(2);
    const [sniper, target] = w.players;
    w.put(sniper, 0, 40);
    w.put(target, 0, 160);
    w.run(0.3);
    w.use('adlerauge');
    expect(w.of('scopeCancel')).toHaveLength(1);
    expect(sniper.items[0]).toMatchObject({ id: 'adlerauge', charges: 2 });
    w.aimAndRelease('adlerauge', 0.5);
    expect(w.of('scopeCancel')).toHaveLength(2);
    expect(w.of('tracer')).toHaveLength(0);
    expect(sniper.items[0]?.charges).toBe(2);
    expect(target.mode).toBe('normal');
  });

  it('Adlerauge: Zielfernrohr bremst, lädt 0,8 s und trifft genau aufs Fadenkreuz auf 120 m; das Ziel sieht den Laser', () => {
    const w = world(2);
    const [sniper, target] = w.players;
    w.put(sniper, 0, 40);
    w.put(target, 0, 160);
    w.run(0.3);
    let lasered = false;
    let scopedSpeed = 1;
    w.aimAndRelease('adlerauge', 1, 0, () => {
      lasered ||= target.lasered;
      scopedSpeed = sniper.speedMul;
    });
    expect(lasered).toBe(true);
    expect(scopedSpeed).toBeLessThan(0.5);
    expect(target.mode).toBe('stunned');
    expect(target.koLevel).toBe(3);
    expect(sniper.items[0]?.charges).toBe(1);
    expect(w.of('tracer')[0]).toMatchObject({ hit: true, itemId: 'adlerauge' });
    w.run(0.3);
    expect(target.pos.y).toBeGreaterThan(1);
  });

  it('Adlerauge: daneben ist daneben (kein Einrasten), Wände blocken', () => {
    const w = world(2, { props: [{ type: 'box', x: 20, z: 100, size: [6, 6, 1], surface: 'rock' }] });
    const [sniper, target] = w.players;
    w.put(sniper, 0, 40);
    w.put(target, 3, 160);
    w.run(0.3);
    // 3 m neben der Ziellinie: Das Fadenkreuz bremst zwar, aber der Schuss geht vorbei.
    w.aimAndRelease('adlerauge', 1);
    expect(target.mode).toBe('normal');
    expect(w.of('tracer')[0].hit).toBe(false);
    // Hinter der Wand: blockt.
    w.put(target, 20, 110);
    w.put(sniper, 20, 60);
    w.run(0.2);
    w.aimAndRelease('adlerauge', 1);
    expect(target.mode).toBe('normal');
    expect(w.of('tracer')[1].to.z).toBeLessThan(100);
  });

  it('Zielhilfe beim Antippen: dreht zum nächsten Gegner vor einem; gezielt geht es genau in Blickrichtung', () => {
    const w = world(3);
    const [shooter, left, behind] = w.players;
    w.put(shooter, 0, 100);
    w.put(left, -14, 125); // 30° links, 28 m
    w.put(behind, 0, 85); // hinter dem Schützen: zählt nicht
    w.run(0.3);
    w.use('korkenknaller');
    expect(left.mode).toBe('stunned');
    expect(behind.mode).toBe('normal');
    // Gezielt (gehalten) in Blickrichtung: kein Gegner vorn – geht ins Leere.
    w.run(6);
    w.aimAndRelease('korkenknaller', 0.4);
    expect(w.of('tracer')[1].hit).toBe(false);
  });

  it('Zielkreis: beim Zielen verschiebt hoch/runter ziehen die Entfernung', () => {
    const w = world(1);
    const p = w.players[0];
    w.put(p, 0, 40);
    w.run(0.3);
    w.sim.items.give(p, 'himmelspost');
    w.intents.get('p0')!.aimItem = true;
    w.run(0.3);
    const near = w.sim.items.preview(p)!.at!.z;
    for (let i = 0; i < 18; i++) {
      w.intents.get('p0')!.aimPitch = 0.01; // pro Schritt: Karte nach oben ziehen
      w.tick();
    }
    const far = w.sim.items.preview(p)!.at!.z;
    expect(far).toBeGreaterThan(near + 20);
    w.intents.get('p0')!.aimPitch = 0;
    w.intents.get('p0')!.aimItem = false;
    w.intents.get('p0')!.useItem = true;
    w.tick();
    expect(w.of('strike')[0].pos.z).toBeCloseTo(far, 0);
  });

  it('XXL-Brezel: der Riese rennt Gegner um, sie fliegen weit weg', () => {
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
    expect(w.of('hit').some((e) => e.playerId === 'p1' && e.cause === 'xxlbrezel' && e.ko === 2)).toBe(true);
    w.intents.get('p0')!.moveY = 0;
    w.run(2);
    expect(other.pos.z).toBeGreaterThan(114);
  });

  it('Miesepeter-Wolke: zieht zum Gegner und blitzt ihn an', () => {
    const w = world(2);
    const [caster, victim] = w.players;
    w.put(caster, 0, 40);
    w.put(victim, 0, 100);
    w.run(0.3);
    w.use('miesepeterwolke');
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
