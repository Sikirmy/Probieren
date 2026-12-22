// Meilenstein 13: Trickschuss-Tore (Abkürzung für Ball und Spieler, Propeller blockt) und Hochabschlag.
import { beforeAll, describe, expect, it } from 'vitest';
import { HOLES, cloneBalancing } from '@krawall/shared';
import type { GateDef, HoleDef } from '@krawall/shared';
import { initPhysics } from '../src/sim/physics';
import { SimWorld } from '../src/sim/SimWorld';
import { idleIntent } from '../src/sim/types';
import type { PlayerIntent, SimEvent } from '../src/sim/types';
import { DT, flatHole } from './helpers';

beforeAll(() => initPhysics());

/** Ring 30 m vor dem Abschlag, 4 m hoch, Landezone kurz vor dem Grün (z = 290). */
const GATE: GateDef = { x: 0, y: 4, z: 30, radius: 3, rot: 0, target: { x: 0, z: 290 } };

function world(gates: GateDef[], overrides: Partial<HoleDef> = {}) {
  const bal = cloneBalancing();
  const sim = new SimWorld(flatHole('fairway', { gates, ...overrides }), bal, 3);
  sim.slotCount = 1;
  const player = sim.addPlayer('p0', 0);
  const intents = new Map<string, PlayerIntent>([['p0', idleIntent(bal.shot.defaultAngle)]]);
  const events: SimEvent[] = [];
  const tick = () => {
    sim.step(DT, intents);
    events.push(...sim.drainEvents());
  };
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) tick();
  };
  const gateEvents = () => events.filter((e): e is Extract<SimEvent, { type: 'gate' }> => e.type === 'gate');
  return { sim, player, intents, events, tick, run, gateEvents };
}

/** Ball am Boden bei (x, z) so abschiessen, dass er bei z = 30 etwa auf Höhe `y` ist. */
function shootThrough(w: ReturnType<typeof world>, x: number, y: number) {
  const ball = w.player.ball;
  ball.place(x, 0.2, 10);
  w.tick();
  // Flacher Schuss: 20 m bis zum Ring, Höhe y dort.
  const g = w.sim.bal.world.gravity;
  const vz = 24;
  const t = 20 / vz;
  const vy = (y - 0.2 + 0.5 * g * t * t) / t;
  ball.launch({ x: 0, y: vy, z: vz }, 0, 'p0');
}

describe('Trickschuss-Tor', () => {
  it('schiesst einen Ball, der durch den Ring fliegt, in die Landezone vor der Fahne', () => {
    const w = world([GATE]);
    shootThrough(w, 0.5, 4.2);
    w.run(1.2);
    const pass = w.gateEvents().find((e) => e.action === 'pass');
    expect(pass).toMatchObject({ who: 'ball', playerId: 'p0', index: 0 });
    // Erster Aufsetzer nahe der Landezone.
    w.events.length = 0;
    for (let i = 0; i < 900 && !w.events.some((e) => e.type === 'bounce'); i++) w.tick();
    const bounce = w.events.find((e): e is Extract<SimEvent, { type: 'bounce' }> => e.type === 'bounce');
    expect(bounce).toBeDefined();
    expect(Math.hypot(bounce!.pos.x - 0, bounce!.pos.z - 290)).toBeLessThan(4);
  });

  it('daneben, darüber oder rückwärts löst nichts aus', () => {
    const w = world([GATE]);
    shootThrough(w, 6, 4); // 6 m neben der Mitte: am Ring vorbei
    w.run(1.5);
    expect(w.gateEvents()).toHaveLength(0);
    const back = world([{ ...GATE, rot: 180 }]); // Pfeil zeigt zum Abschlag
    shootThrough(back, 0, 4);
    back.run(1.5);
    expect(back.gateEvents()).toHaveLength(0);
  });

  it('Propeller: Die Nabe blockt, die Lücke zwischen den Flügeln lässt durch', () => {
    // Zwei Flügel, stehend (keine Drehung): einer zeigt nach rechts (+u), einer nach links.
    const gate: GateDef = { ...GATE, blades: 2, spin: 0 };
    const hub = world([gate]);
    shootThrough(hub, 0, 4);
    hub.run(1);
    expect(hub.gateEvents()[0]).toMatchObject({ action: 'block' });
    // Der Ball prallt zurück (fliegt danach Richtung Abschlag).
    expect(hub.player.ball.vel.z).toBeLessThan(0);

    const gap = world([gate]);
    shootThrough(gap, 0, 6.2); // 2,2 m über der Nabe: zwischen den waagrechten Flügeln
    gap.run(1);
    expect(gap.gateEvents()[0]).toMatchObject({ action: 'pass' });
  });

  it('Spieler, der durch den Ring springt, fliegt zur Landezone', () => {
    const w = world([GATE]);
    const p = w.player;
    p.teleport(0, 0, 26, 0);
    w.tick();
    p.launch(0, 9, 9);
    let landed = false;
    for (let i = 0; i < 900 && !landed; i++) {
      w.tick();
      landed = w.gateEvents().length > 0 && p.grounded;
    }
    expect(w.gateEvents()[0]).toMatchObject({ action: 'pass', who: 'player' });
    expect(Math.hypot(p.pos.x, p.pos.z - 290)).toBeLessThan(6);
  });
});

describe('Hochabschlag', () => {
  it('von einer schwebenden Insel fliegt der Schlag weiter', () => {
    const shot = (onIsland: boolean) => {
      const props = onIsland ? [{ type: 'island' as const, x: 0, z: 10, y: 6, size: [6, 2], surface: 'fairway' as const }] : [];
      const w = world([], { props });
      const p = w.player;
      const y = onIsland ? 7.2 : 0.2;
      p.teleport(0, onIsland ? 7 : 0, 8.5, 0);
      p.ball.place(0, y, 10);
      w.run(0.3);
      w.intents.get('p0')!.shotHeld = true;
      w.run(0.6);
      w.intents.get('p0')!.shotHeld = false;
      w.tick();
      const event = w.events.find((e): e is Extract<SimEvent, { type: 'shot' }> => e.type === 'shot');
      return { event, vz: p.ball.vel.z };
    };
    const ground = shot(false);
    const high = shot(true);
    expect(ground.event?.highTee).toBeUndefined();
    expect(high.event?.highTee).toBe(true);
    expect(high.vz).toBeGreaterThan(ground.vz * 1.15);
  });
});

describe('Tore in den Kursen', () => {
  it('jeder Sprungpilz neben einem freien Tor schiesst den Spieler hindurch und in die Landezone', () => {
    const results: string[] = [];
    for (const hole of HOLES.values()) {
      for (const [index, gate] of (hole.gates ?? []).entries()) {
        if (gate.blades) continue;
        const pad = hole.props.find((p) => p.type === 'pad' && Math.hypot(p.x - gate.x, p.z - gate.z) < 15);
        expect(pad, `${hole.id}: Sprungpilz zum Tor ${index}`).toBeDefined();
        const bal = cloneBalancing();
        const sim = new SimWorld(hole, bal, 1);
        sim.slotCount = 1;
        const player = sim.addPlayer('p0', 0);
        const intents = new Map<string, PlayerIntent>([['p0', idleIntent(bal.shot.defaultAngle)]]);
        sim.step(DT, intents);
        const top = (pad!.y ?? sim.terrain.heightAt(pad!.x, pad!.z)) + 0.35;
        player.teleport(pad!.x, top, pad!.z, 0);
        let passed = false;
        for (let i = 0; i < 60 * 8; i++) {
          sim.step(DT, intents);
          for (const e of sim.drainEvents()) if (e.type === 'gate' && e.action === 'pass' && e.index === index) passed = true;
          if (passed && player.grounded) break;
        }
        const miss = Math.hypot(player.pos.x - gate.target.x, player.pos.z - gate.target.z);
        results.push(`${hole.id}#${index}: ${passed ? 'durch' : 'vorbei'} ${miss.toFixed(1)} m`);
        expect(passed, `${hole.id}: Tor ${index}`).toBe(true);
        expect(miss, `${hole.id}: Landung`).toBeLessThan(8);
      }
    }
    expect(results.length).toBeGreaterThanOrEqual(9);
  }, 20000);

  it('jedes Loch hat mindestens ein Tor, die Landezonen liegen nah an der Fahne', () => {
    for (const hole of HOLES.values()) {
      expect(hole.gates?.length ?? 0, hole.id).toBeGreaterThan(0);
      for (const gate of hole.gates ?? []) {
        expect(Math.hypot(gate.target.x - hole.hole.x, gate.target.z - hole.hole.z), hole.id).toBeLessThan(30);
      }
    }
  });
});
