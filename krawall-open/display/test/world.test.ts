import { beforeAll, describe, expect, it } from 'vitest';
import type { MoverDef, PropDef } from '@krawall/shared';
import { moverPosition } from '@krawall/shared';
import { initPhysics } from '../src/sim/physics';
import { createHarness, flatHole } from './helpers';

beforeAll(async () => {
  await initPhysics();
});

const raft: MoverDef = { x: 0, y: 1.5, z: 60, size: [4, 0.6, 4], path: [0, 0, 16], period: 6, surface: 'wood', look: 'floss' };
const lift: MoverDef = { x: 8, y: 1, z: 40, size: [3, 0.5, 3], path: [0, 6, 0], period: 5, surface: 'rock', look: 'platte' };

describe('Bewegliche Plattformen', () => {
  it('folgen ihrer Bahn hin und zurück', () => {
    expect(moverPosition(raft, 0)).toEqual({ x: 0, y: 1.5, z: 60 });
    const half = moverPosition(raft, raft.period / 2);
    expect(half.z).toBeCloseTo(76, 5);
    expect(moverPosition(raft, raft.period).z).toBeCloseTo(60, 5);
  });

  it('tragen einen stehenden Spieler eine ganze Runde mit', () => {
    const h = createHarness(flatHole('fairway', { movers: [raft] }));
    const m = h.sim.movers[0];
    const player = h.sim.players[0];
    player.teleport(m.pos.x + 0.5, m.pos.y + m.half.y + 0.05, m.pos.z, 0);
    let worst = 0;
    h.run(raft.period * 1.5, () => {
      worst = Math.max(worst, Math.abs(player.pos.y - (m.pos.y + m.half.y)));
      expect(Math.abs(player.pos.z - m.pos.z)).toBeLessThan(0.3);
    });
    expect(worst).toBeLessThan(0.1);
    expect(player.grounded).toBe(true);
    expect(player.mode).toBe('normal');
  });

  it('heben einen Spieler auf dem Lift nach oben und lassen ihn wieder ab', () => {
    const h = createHarness(flatHole('fairway', { movers: [lift] }));
    const m = h.sim.movers[0];
    const player = h.sim.players[0];
    player.teleport(m.pos.x, m.pos.y + m.half.y + 0.05, m.pos.z, 0);
    h.run(lift.period / 2);
    expect(player.pos.y).toBeGreaterThan(7);
    expect(Math.abs(player.pos.y - (m.pos.y + m.half.y))).toBeLessThan(0.1);
    h.run(lift.period / 2);
    expect(player.pos.y).toBeLessThan(2);
    expect(Math.abs(player.pos.y - (m.pos.y + m.half.y))).toBeLessThan(0.1);
  });

  it('fangen einen fallenden Spieler auf', () => {
    const h = createHarness(flatHole('fairway', { movers: [{ ...lift, path: [0, 0, 0] }] }));
    const m = h.sim.movers[0];
    const player = h.sim.players[0];
    player.teleport(m.pos.x, m.pos.y + 12, m.pos.z, 0);
    h.run(1.5);
    expect(player.pos.y).toBeCloseTo(m.pos.y + m.half.y, 1);
  });

  it('nehmen einen liegenden Ball mit', () => {
    const h = createHarness(flatHole('fairway', { movers: [raft] }));
    const m = h.sim.movers[0];
    const ball = h.sim.players[0].ball;
    h.sim.players[0].teleport(0, 0.05, 0, 0);
    ball.place(m.pos.x + 1, m.pos.y + m.half.y + ball.radius + 0.02, m.pos.z);
    h.run(raft.period / 2);
    expect(ball.pos.z - m.pos.z).toBeLessThan(1.5);
    expect(Math.abs(ball.pos.y - ball.radius - (m.pos.y + m.half.y))).toBeLessThan(0.1);
  });
});

describe('Schwebende Inseln', () => {
  const island: PropDef = { type: 'island', x: 0, y: 6, z: 80, size: [5, 2], surface: 'fairway' };

  it('zählen als Boden, aber nicht als fester Boden für Bots und Rettung', () => {
    const h = createHarness(flatHole('fairway', { props: [island] }));
    expect(h.sim.groundY(0, 80)).toBeCloseTo(7, 1);
    expect(h.sim.groundY(0, 80, true)).toBeCloseTo(0, 1);
  });

  it('tragen einen Spieler, der darauf landet', () => {
    const h = createHarness(flatHole('fairway', { props: [island] }));
    const player = h.sim.players[0];
    player.teleport(1, 10, 80, 0);
    h.run(1.5);
    expect(player.pos.y).toBeCloseTo(7, 1);
    expect(player.grounded).toBe(true);
  });
});
