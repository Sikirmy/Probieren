// Mehrere Spieler gleichzeitig auf einem Loch (Meilenstein 3).
import { beforeAll, describe, expect, it } from 'vitest';
import { MAX_PLAYERS, cloneBalancing, getHole } from '@krawall/shared';
import { initPhysics } from '../src/sim/physics';
import { SimWorld } from '../src/sim/SimWorld';
import { idleIntent } from '../src/sim/types';
import type { PlayerIntent } from '../src/sim/types';
import { DT, flatHole } from './helpers';

beforeAll(() => initPhysics());

function world(count: number, hole = flatHole()) {
  const bal = cloneBalancing();
  const sim = new SimWorld(hole, bal, 7);
  sim.slotCount = count;
  const intents = new Map<string, PlayerIntent>();
  for (let i = 0; i < count; i++) {
    sim.addPlayer(`p${i}`, i);
    intents.set(`p${i}`, idleIntent(bal.shot.defaultAngle));
  }
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) sim.step(DT, intents);
  };
  return { sim, bal, intents, run };
}

describe('Acht Spieler am Abschlag', () => {
  it.each([flatHole(), getHole('wald-01')])('stehen nebeneinander, jeder mit eigenem Ball in Reichweite ($id)', (hole) => {
    const { sim, bal, run } = world(MAX_PLAYERS, hole);
    run(1);
    for (const player of sim.players) {
      expect(player.mode).toBe('normal');
      expect(player.grounded).toBe(true);
      expect(player.inShotRange).toBe(true);
      expect(player.ball.phase).toBe('resting');
      // Niemand startet im Wasser oder im Aus.
      expect(sim.terrain.inBounds(player.pos.x, player.pos.z, 1)).toBe(true);
      if (hole.waterLevel !== null) expect(player.pos.y).toBeGreaterThan(hole.waterLevel + 0.2);
    }
    for (let i = 0; i < sim.players.length; i++) {
      for (let j = i + 1; j < sim.players.length; j++) {
        const a = sim.players[i];
        const b = sim.players[j];
        expect(Math.hypot(a.ball.pos.x - b.ball.pos.x, a.ball.pos.z - b.ball.pos.z)).toBeGreaterThan(bal.ball.radius * 4);
        expect(Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z)).toBeGreaterThan(0.8);
      }
    }
  });

  it('schlagen gleichzeitig ab – jeder nur seinen eigenen Ball', () => {
    const { sim, intents, run } = world(MAX_PLAYERS);
    run(0.5);
    const starts = sim.players.map((p) => ({ x: p.ball.pos.x, z: p.ball.pos.z }));
    // Die Spieler 0–3 laden auf und schlagen, 4–7 tun nichts.
    for (let i = 0; i < 4; i++) intents.get(`p${i}`)!.shotHeld = true;
    run(0.6);
    for (let i = 0; i < 4; i++) intents.get(`p${i}`)!.shotHeld = false;
    run(3);
    sim.players.forEach((player, i) => {
      const moved = Math.hypot(player.ball.pos.x - starts[i].x, player.ball.pos.z - starts[i].z);
      if (i < 4) {
        expect(player.strokes).toBe(1);
        expect(moved).toBeGreaterThan(20);
        expect(player.ball.lastHitBy).toBe(player.id);
      } else {
        expect(player.strokes).toBe(0);
        expect(moved).toBeLessThan(0.05);
      }
    });
  });

  it('nimmt einen Spieler samt Ball aus der Welt, die anderen spielen weiter', () => {
    const { sim, intents, run } = world(3);
    run(0.3);
    const bodies = sim.world.bodies.len();
    expect(sim.removePlayer('p1')).toBe(true);
    expect(sim.removePlayer('p1')).toBe(false);
    expect(sim.players.map((p) => p.id)).toEqual(['p0', 'p2']);
    expect(sim.balls.map((b) => b.ownerId)).toEqual(['p0', 'p2']);
    expect(sim.world.bodies.len()).toBe(bodies - 2);

    intents.get('p2')!.shotHeld = true;
    run(0.5);
    intents.get('p2')!.shotHeld = false;
    run(2);
    expect(sim.getPlayer('p2')!.strokes).toBe(1);
    expect(sim.getPlayer('p0')!.strokes).toBe(0);
  });

  it('meldet jedes Einlochen einzeln, in der richtigen Reihenfolge', () => {
    const { sim, run } = world(3);
    run(0.3);
    const hole = sim.holePos;
    // Bälle nacheinander direkt neben das Loch legen und sanft hineinrollen lassen.
    const order: string[] = [];
    for (const id of ['p2', 'p0', 'p1']) {
      const player = sim.getPlayer(id)!;
      player.ball.place(hole.x, hole.y + player.ball.radius, hole.z - 0.9);
      player.ball.launch({ x: 0, y: 0, z: 1.5 }, 0, id);
      for (let i = 0; i < 240 && player.mode !== 'finished'; i++) run(DT);
      for (const e of sim.drainEvents()) if (e.type === 'holeIn') order.push(e.playerId);
    }
    expect(order).toEqual(['p2', 'p0', 'p1']);
    expect(sim.players.every((p) => p.mode === 'finished')).toBe(true);
    const times = ['p2', 'p0', 'p1'].map((id) => sim.getPlayer(id)!.holedAt!);
    expect(times[0]).toBeLessThan(times[1]);
    expect(times[1]).toBeLessThan(times[2]);
  });
});
