import { cloneBalancing } from '@krawall/shared';
import type { Balancing, HoleDef, SurfaceType } from '@krawall/shared';
import { SimWorld } from '../src/sim/SimWorld';
import { idleIntent } from '../src/sim/types';
import type { PlayerIntent, SimEvent } from '../src/sim/types';

export const DT = 1 / 60;

/** Ebenes Testloch: 60 m breit, 400 m lang, ein einziger Untergrund. Abschlag bei z = 0, Loch bei z = 300. */
export function flatHole(surface: SurfaceType = 'fairway', overrides: Partial<HoleDef> = {}): HoleDef {
  return {
    id: 'test-flat',
    name: 'Testwiese',
    biome: 'wald',
    par: 4,
    bounds: { minX: -30, maxX: 30, minZ: -20, maxZ: 380 },
    cell: 2,
    waterLevel: null,
    killY: -20,
    base: { height: 0, surface },
    terrain: [{ op: 'ellipse', x: 0, z: 300, rx: 12, rz: 12, surface: 'green' }],
    props: [],
    scatter: [],
    tee: { x: 0, z: 0, yaw: 0 },
    hole: { x: 0, z: 300 },
    checkpoints: [
      { x: 0, z: 40 },
      { x: 0, z: 120 },
    ],
    itemSpawns: [],
    hazards: [],
    wind: { min: 0, max: 0 },
    ...overrides,
  };
}

export interface Harness {
  sim: SimWorld;
  bal: Balancing;
  events: SimEvent[];
  intent: PlayerIntent;
  /** Rechnet `seconds` weiter; `each` darf pro Schritt den Intent anpassen. */
  run(seconds: number, each?: (t: number) => void): void;
  /** Rechnet, bis `done` true liefert (oder das Zeitlimit erreicht ist). Liefert die verstrichene Zeit. */
  runUntil(done: () => boolean, maxSeconds?: number): number;
}

export function createHarness(hole: HoleDef, tweak?: (bal: Balancing) => void): Harness {
  const bal = cloneBalancing();
  tweak?.(bal);
  const sim = new SimWorld(hole, bal, 42);
  sim.addPlayer('p1', 0);
  const intent = idleIntent(bal.shot.defaultAngle);
  const intents = new Map([['p1', intent]]);
  const events: SimEvent[] = [];
  const tick = () => {
    sim.step(DT, intents);
    events.push(...sim.drainEvents());
    intent.jump = false;
    intent.dive = false;
    intent.aimDelta = 0;
  };
  return {
    sim,
    bal,
    events,
    intent,
    run(seconds, each) {
      const steps = Math.round(seconds / DT);
      for (let i = 0; i < steps; i++) {
        each?.(i * DT);
        tick();
      }
    },
    runUntil(done, maxSeconds = 60) {
      let t = 0;
      while (!done() && t < maxSeconds) {
        tick();
        t += DT;
      }
      return t;
    },
  };
}

/** Lädt den Schlag `chargeSeconds` lang auf, lässt los und wartet, bis der Ball liegt. */
export function shootAndSettle(h: Harness, angleIndex: number, chargeSeconds: number): number {
  const ball = h.sim.players[0].ball;
  const startZ = ball.pos.z;
  h.intent.angleIndex = angleIndex;
  h.intent.shotHeld = true;
  h.run(chargeSeconds);
  h.intent.shotHeld = false;
  h.run(0.1);
  h.runUntil(() => ball.phase !== 'moving', 90);
  return Math.hypot(ball.pos.x, ball.pos.z - startZ);
}
