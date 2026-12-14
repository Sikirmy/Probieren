// Mess-Skript (kein Test): Schlagweiten je Winkelstufe und Untergrund.
import { initPhysics } from '../src/sim/physics';
import { createHarness, flatHole, shootAndSettle } from './helpers';

await initPhysics();
for (const surface of ['fairway', 'green', 'rough', 'sand'] as const) {
  const row: string[] = [];
  for (let a = 0; a < 5; a++) {
    for (const charge of [0.6, 1.2, 1.7]) {
      const h = createHarness(flatHole(surface));
      const d = shootAndSettle(h, a, charge);
      row.push(`${h.bal.shot.angles[a].deg}°@${charge}s=${d.toFixed(0)}m`);
      h.sim.dispose();
    }
  }
  console.log(surface.padEnd(8), row.join('  '));
}
