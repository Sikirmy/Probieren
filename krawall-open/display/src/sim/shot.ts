// Schlag-Mathematik: Abschlaggeschwindigkeit und Flugbahn-Vorschau. Reine Funktionen.

import { DEG2RAD } from '@krawall/shared';
import type { Balancing, SurfaceType, Vec3 } from '@krawall/shared';

/** Tempo des Balls für eine Ladung (0..overchargeMax) und Winkelstufe. */
export function shotSpeed(bal: Balancing, angleIndex: number, power: number): number {
  const s = bal.shot;
  const p = Math.max(s.minPower, power);
  const base = Math.pow(Math.min(p, 1), s.powerExponent);
  // Über 100 % wächst die Kraft linear weiter (110 % Ladung = 110 % Kraft).
  return s.maxSpeed * s.angles[angleIndex].speedMul * base * Math.max(1, p);
}

/** Abschlagvektor ohne Streuung (Zielrichtung = Kamerarichtung). */
export function shotVelocity(bal: Balancing, angleIndex: number, power: number, yaw: number): Vec3 {
  const speed = shotSpeed(bal, angleIndex, power);
  const elevation = bal.shot.angles[angleIndex].deg * DEG2RAD;
  const horizontal = speed * Math.cos(elevation);
  return { x: Math.sin(yaw) * horizontal, y: speed * Math.sin(elevation), z: Math.cos(yaw) * horizontal };
}

/** Rollstrecke auf ebenem Boden bei Starttempo v0 (aus der Rollverzögerung des Untergrunds). */
export function rollDistance(bal: Balancing, surface: SurfaceType, v0: number): number {
  const { rollDecel: c0, rollDrag: c1 } = bal.surfaces[surface];
  if (c1 <= 1e-6) return (v0 * v0) / (2 * c0);
  return v0 / c1 - (c0 / (c1 * c1)) * Math.log(1 + (c1 * v0) / c0);
}

/**
 * Punkte der Ziel-Vorschau: der erste Teil (previewFraction) der Flugkurve, ohne Wind.
 * Bei 0° (Putt) eine gerade Linie über den ersten Teil der erwarteten Rollstrecke.
 */
export function previewPoints(
  bal: Balancing,
  start: Vec3,
  velocity: Vec3,
  surface: SurfaceType,
  count: number,
  out: Vec3[] = [],
): Vec3[] {
  const g = bal.world.gravity;
  const fraction = bal.shot.previewFraction;
  out.length = 0;
  if (velocity.y > 0.01) {
    const flightTime = (2 * velocity.y) / g;
    for (let i = 1; i <= count; i++) {
      const t = (i / count) * flightTime * fraction;
      out.push({
        x: start.x + velocity.x * t,
        y: start.y + velocity.y * t - 0.5 * g * t * t,
        z: start.z + velocity.z * t,
      });
    }
  } else {
    const speed = Math.hypot(velocity.x, velocity.z);
    const length = rollDistance(bal, surface, speed) * fraction;
    const dx = speed > 0 ? velocity.x / speed : 0;
    const dz = speed > 0 ? velocity.z / speed : 1;
    for (let i = 1; i <= count; i++) {
      const d = (i / count) * length;
      out.push({ x: start.x + dx * d, y: start.y, z: start.z + dz * d });
    }
  }
  return out;
}
