// Vergleicht für einen Bot Vorhersage und Wirklichkeit:  npx tsx display/test/bottrace.ts <loch> <bots> <seed> <bot-index>
import { HOLES, cloneBalancing, mulberry32 } from '@krawall/shared';
import { BotBrain } from '../src/sim/Bot';
import { NavGrid } from '../src/sim/NavGrid';
import { initPhysics } from '../src/sim/physics';
import { SimWorld } from '../src/sim/SimWorld';
import type { PlayerIntent } from '../src/sim/types';

const DT = 1 / 60;
const [holeId, countArg, seedArg, whoArg] = process.argv.slice(2);
const count = Number(countArg ?? 6);
const seed = Number(seedArg ?? 1);
const who = Number(whoArg ?? 0);
await initPhysics();
const hole = HOLES.get(holeId ?? 'wald-01')!;
const sim = new SimWorld(hole, cloneBalancing(), seed);
sim.slotCount = count;
const nav = new NavGrid(sim);
const bots: BotBrain[] = [];
for (let i = 0; i < count; i++) bots.push(new BotBrain(sim, nav, sim.addPlayer(`bot${i}`, i), mulberry32(seed * 100 + i)));
const me = sim.players[who];
interface Pending {
  text: string;
  expected: { ok: boolean; x: number; z: number };
}
// In einem Objekt, damit TypeScript die Zuweisung aus dem Callback mitbekommt.
const state: { pending: Pending | null } = { pending: null };
const f = (n: number) => n.toFixed(0);
bots[who].trace = (info) => {
  const a = sim.bal.shot.angles[info.plan.angleIndex];
  state.pending = { text: `von (${f(info.from.x)}, ${f(info.from.z)}) ${a.label} ${(info.plan.power * 100).toFixed(0)} % Richtung ${((info.plan.yaw * 180) / Math.PI).toFixed(0)}° -> erwartet ${info.expected.ok ? `(${f(info.expected.x)}, ${f(info.expected.z)}) ${info.expected.surface}` : 'WASSER'}`, expected: info.expected };
};
const intents = new Map<string, PlayerIntent>();
let shots = 0;
let wasMoving = false;
while (sim.time < 200 && me.mode !== 'finished' && shots < 16) {
  sim.players.forEach((p, i) => intents.set(p.id, bots[i].step(DT)));
  sim.step(DT, intents);
  let water: { x: number; z: number } | null = null;
  for (const e of sim.drainEvents()) if (e.type === 'hazard' && e.playerId === me.id && e.who === 'ball') water = e.pos;
  const moving = me.ball.phase === 'moving';
  const pending = state.pending;
  if (pending && (water || (wasMoving && !moving))) {
    const real = water ? `WASSER bei (${f(water.x)}, ${f(water.z)})` : `(${f(me.ball.pos.x)}, ${f(me.ball.pos.z)}) ${me.ball.surface}`;
    const off = water || !pending.expected.ok ? '' : ` · Abweichung ${Math.hypot(me.ball.pos.x - pending.expected.x, me.ball.pos.z - pending.expected.z).toFixed(1)} m`;
    console.log(`${sim.time.toFixed(0).padStart(3)} s  ${pending.text} · wirklich ${real}${off}`);
    state.pending = null;
    shots++;
  }
  wasMoving = moving;
}
