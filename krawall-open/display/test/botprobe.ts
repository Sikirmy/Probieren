// Misst, wie Bots die Löcher spielen:  npx tsx display/test/botprobe.ts [Anzahl Bots] [Seed] [Loch-Präfix]
import { HOLES, cloneBalancing, mulberry32 } from '@krawall/shared';
import { BotBrain } from '../src/sim/Bot';
import { NavGrid } from '../src/sim/NavGrid';
import { initPhysics } from '../src/sim/physics';
import { SimWorld } from '../src/sim/SimWorld';
import type { PlayerIntent } from '../src/sim/types';

const DT = 1 / 60;
const count = Number(process.argv[2] ?? 4);
const seed = Number(process.argv[3] ?? 1);

await initPhysics();
const only = process.argv[4];
for (const hole of HOLES.values()) {
  if (only && !hole.id.startsWith(only)) continue;
  const bal = cloneBalancing();
  const sim = new SimWorld(hole, bal, seed);
  sim.slotCount = count;
  const t0 = performance.now();
  const nav = new NavGrid(sim);
  const navMs = performance.now() - t0;
  const path = nav.findPath(hole.tee.x, hole.tee.z, hole.hole.x, hole.hole.z);
  let length = 0;
  if (path) for (let i = 1; i < path.length; i++) length += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
  const bots: BotBrain[] = [];
  for (let i = 0; i < count; i++) bots.push(new BotBrain(sim, nav, sim.addPlayer(`bot${i}`, i), mulberry32(seed * 100 + i)));
  const intents = new Map<string, PlayerIntent>();
  const hazards = new Map<string, number>();
  const limit = bal.match.timeLimitByPar[String(hole.par)];
  const t1 = performance.now();
  let steps = 0;
  while (sim.time < limit + 60 && sim.players.some((p) => p.mode !== 'finished')) {
    sim.players.forEach((p, i) => intents.set(p.id, bots[i].step(DT)));
    sim.step(DT, intents);
    for (const e of sim.drainEvents()) {
      if (e.type !== 'hazard') continue;
      const key = `${e.playerId}:${e.who === 'ball' ? 'Ball' : 'Spieler'} ${e.reason}`;
      hazards.set(key, (hazards.get(key) ?? 0) + 1);
    }
    steps++;
  }
  const ms = (performance.now() - t1) / steps;
  console.log(`\n${hole.id} „${hole.name}“ Par ${hole.par} · Limit ${limit} s · Luftlinie ${Math.hypot(hole.hole.x - hole.tee.x, hole.hole.z - hole.tee.z).toFixed(0)} m · Fussweg ${path ? length.toFixed(0) + ' m' : 'KEINER'} · NavGrid ${navMs.toFixed(0)} ms · ${ms.toFixed(3)} ms/Schritt`);
  for (const p of sim.players) {
    const hz = [...hazards].filter(([k]) => k.startsWith(p.id + ':')).map(([k, n]) => `${k.split(':')[1]}×${n}`).join(' ');
    console.log(`  ${p.id}: ${p.holedAt === null ? 'NICHT eingelocht' : `eingelocht nach ${p.holedAt.toFixed(0)} s`} · ${p.strokes} Schläge · ${hz || 'kein Reset'}${p.holedAt === null ? ` · steht bei (${p.pos.x.toFixed(0)}, ${p.pos.z.toFixed(0)}), Ball (${p.ball.pos.x.toFixed(0)}, ${p.ball.pos.z.toFixed(0)}) ${p.ball.phase}` : ''}`);
  }
  sim.dispose();
}
