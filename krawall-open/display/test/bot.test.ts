// Wegsuche und Bots (Meilenstein 4).
import { beforeAll, describe, expect, it } from 'vitest';
import { HOLES, cloneBalancing, mulberry32 } from '@krawall/shared';
import type { HoleDef } from '@krawall/shared';
import { BotBrain } from '../src/sim/Bot';
import { NavGrid } from '../src/sim/NavGrid';
import { initPhysics } from '../src/sim/physics';
import { SimWorld } from '../src/sim/SimWorld';
import type { PlayerIntent } from '../src/sim/types';
import { DT, flatHole } from './helpers';

beforeAll(() => initPhysics());

/** Lässt `count` Bots ein Loch spielen, bis alle eingelocht haben oder `maxSeconds` um sind. */
function playHole(hole: HoleDef, count: number, seed: number, maxSeconds: number) {
  const bal = cloneBalancing();
  const sim = new SimWorld(hole, bal, seed);
  sim.slotCount = count;
  const nav = new NavGrid(sim);
  const bots: BotBrain[] = [];
  for (let i = 0; i < count; i++) bots.push(new BotBrain(sim, nav, sim.addPlayer(`bot${i}`, i), mulberry32(seed * 100 + i)));
  const intents = new Map<string, PlayerIntent>();
  let resets = 0;
  while (sim.time < maxSeconds && sim.players.some((p) => p.mode !== 'finished')) {
    sim.players.forEach((p, i) => intents.set(p.id, bots[i].step(DT)));
    sim.step(DT, intents);
    for (const e of sim.drainEvents()) if (e.type === 'hazard') resets++;
  }
  return { sim, nav, resets };
}

describe.each([...HOLES.values()])('Wegenetz für Loch $id', (hole) => {
  it('führt trockenen Fusses vom Abschlag zum Loch und zu jedem Checkpoint', () => {
    const sim = new SimWorld(hole, cloneBalancing(), 1);
    const nav = new NavGrid(sim);
    const water = hole.waterLevel ?? -Infinity;
    for (const target of [hole.hole, ...hole.checkpoints]) {
      const path = nav.findPath(hole.tee.x, hole.tee.z, target.x, target.z);
      expect(path, JSON.stringify(target)).not.toBeNull();
      const last = path![path!.length - 1];
      expect(Math.hypot(last.x - target.x, last.z - target.z)).toBeLessThan(1.5);
      for (const p of path!) {
        expect(nav.isWalkable(p.x, p.z)).toBe(true);
        expect(nav.heightAt(p.x, p.z)).toBeGreaterThan(water + 0.3);
      }
      // Kein Sprung im Weg: Nachbarpunkte liegen höchstens eine Diagonale auseinander.
      for (let i = 1; i < path!.length; i++) {
        expect(Math.hypot(path![i].x - path![i - 1].x, path![i].z - path![i - 1].z)).toBeLessThan(1.6);
      }
    }
    sim.dispose();
  });

  it('sperrt Wasser, Rand und Bäume', () => {
    const sim = new SimWorld(hole, cloneBalancing(), 1);
    const nav = new NavGrid(sim);
    const t = sim.terrain;
    expect(nav.isWalkable(t.minX + 0.5, t.minZ + 0.5)).toBe(false);
    expect(nav.isWalkable(t.maxX + 5, 0)).toBe(false);
    const tree = sim.scatter.find((s) => s.kind === 'tree');
    if (tree) expect(nav.isWalkable(tree.x, tree.z)).toBe(false);
    if (hole.waterLevel !== null) {
      // Irgendwo liegt Wasser – und dort ist kein Weg (ausser auf einem Steg).
      let wet = 0;
      // Geprüft wird in Zellmitten: Dort misst das Wegenetz (ein Steg neben dem Punkt zählt nicht als Wasser).
      for (let x = t.minX + 20.5; x < t.maxX - 20; x += 3) {
        for (let z = t.minZ + 20.5; z < t.maxZ - 20; z += 3) {
          if (sim.groundY(x, z) < hole.waterLevel) {
            wet++;
            expect(nav.isWalkable(x, z)).toBe(false);
          }
        }
      }
      expect(wet).toBeGreaterThan(10);
    }
    sim.dispose();
  });
});

describe('Bot', () => {
  it('locht auf der Testwiese (300 m, kein Hindernis) zügig ein', () => {
    const { sim } = playHole(flatHole(), 1, 3, 150);
    const bot = sim.players[0];
    expect(bot.mode).toBe('finished');
    expect(bot.strokes).toBeGreaterThanOrEqual(3);
    expect(bot.strokes).toBeLessThanOrEqual(9);
    sim.dispose();
  });

  it('spielt mit eigener Streuung: Zwei Bots planen aus gleicher Lage verschiedene Schläge', () => {
    const bal = cloneBalancing();
    const sim = new SimWorld(flatHole(), bal, 5);
    sim.slotCount = 2;
    const nav = new NavGrid(sim);
    const plans: { yaw: number; power: number }[] = [];
    const bots = [0, 1].map((i) => {
      const bot = new BotBrain(sim, nav, sim.addPlayer(`bot${i}`, i), mulberry32(500 + i));
      bot.trace = (info) => {
        plans[i] ??= { yaw: info.plan.yaw, power: info.plan.power };
      };
      return bot;
    });
    const intents = new Map<string, PlayerIntent>();
    for (let step = 0; step < 15 * 60 && sim.players.some((p) => p.strokes === 0); step++) {
      sim.players.forEach((p, i) => intents.set(p.id, bots[i].step(DT)));
      sim.step(DT, intents);
    }
    expect(sim.players.map((p) => p.strokes)).toEqual([1, 1]);
    // Beide zielen grob aufs Loch (geradeaus), aber nicht gleich.
    for (const plan of plans) expect(Math.abs(plan.yaw)).toBeLessThan(0.5);
    expect(Math.abs(plans[0].yaw - plans[1].yaw) + Math.abs(plans[0].power - plans[1].power)).toBeGreaterThan(0.01);
    sim.dispose();
  });

  it('geht kein Risiko ein, das sich nicht lohnt: Vom Abschlag von Loch 1 spielt er nicht blind über den See', () => {
    // Zehn Bots mit verschiedenen Zufallszahlen: Jeder erste Schlag soll trocken bleiben können –
    // gemessen an der Vorhersage für genau den Schlag, den der Bot ausführt.
    const hole = [...HOLES.values()][0];
    let dry = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const sim = new SimWorld(hole, cloneBalancing(), seed);
      const nav = new NavGrid(sim);
      const player = sim.addPlayer('bot', 0);
      const bot = new BotBrain(sim, nav, player, mulberry32(seed));
      let first: boolean | null = null;
      bot.trace = (info) => {
        first ??= info.expected.ok;
      };
      const intents = new Map<string, PlayerIntent>();
      for (let step = 0; step < 600 && first === null; step++) {
        intents.set('bot', bot.step(DT));
        sim.step(DT, intents);
      }
      if (first) dry++;
      sim.dispose();
    }
    expect(dry).toBeGreaterThanOrEqual(8);
  });

  it.each([...HOLES.values()])('vier Bots lochen auf $id innerhalb des Zeitlimits ein', (hole) => {
    const limit = hole.timeLimit ?? cloneBalancing().match.timeLimitByPar[String(hole.par)];
    const { sim, resets } = playHole(hole, 4, 2, limit);
    for (const bot of sim.players) {
      expect(bot.mode, `${bot.id} bei (${bot.pos.x.toFixed(0)}, ${bot.pos.z.toFixed(0)})`).toBe('finished');
      expect(bot.strokes).toBeGreaterThanOrEqual(2);
    }
    // Ein paar Bälle im Wasser gehören dazu, eine Endlosschleife nicht.
    expect(resets).toBeLessThan(40);
    sim.dispose();
  }, 30000);
});
