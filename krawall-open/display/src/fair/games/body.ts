// Gemeinsames Laufen, Springen und Rempeln der Action-Spiele: überall dasselbe Gefühl.

import { angleDiff, clamp } from '@krawall/shared';
import type { PlayerId } from '@krawall/shared';
import type { FairInput } from './MiniGame';

export interface Body {
  id: PlayerId;
  x: number;
  y: number;
  z: number;
  a: number;
  vx: number;
  vy: number;
  vz: number;
  /** Restzeit des Dashs, Pause bis zum nächsten und Taumeln nach einem Rempler (s). */
  dash: number;
  cd: number;
  hit: number;
}

export const GRAVITY = 24;

export const body = (id: PlayerId, x = 0, z = 0, a = 0): Body => ({ id, x, y: 0, z, a, vx: 0, vy: 0, vz: 0, dash: 0, cd: 0, hit: 0 });

/** Beschleunigen, bremsen, drehen. `speed` = Tempo bei vollem Stick (m/s). Schwerkraft und Boden macht das Spiel. */
export function walk(p: Body, inp: FairInput, dt: number, speed: number, ground = true): void {
  p.cd = Math.max(0, p.cd - dt);
  p.dash = Math.max(0, p.dash - dt);
  p.hit = Math.max(0, p.hit - dt);
  const drag = p.hit > 0 ? 2.2 : p.dash > 0 ? 1.6 : ground ? 6 : 1.8;
  const push = (p.hit > 0 ? 0.12 : 1) * (ground ? 6 : 2.6) * speed;
  const l = Math.max(1, Math.hypot(inp.mx, inp.my));
  if (p.dash <= 0) {
    p.vx += (inp.mx / l) * push * dt;
    p.vz += (-inp.my / l) * push * dt;
  }
  const k = Math.exp(-drag * dt);
  p.vx *= k;
  p.vz *= k;
  if (p.hit <= 0 && Math.hypot(inp.mx, inp.my) > 0.12) p.a += angleDiff(p.a, Math.atan2(inp.mx, -inp.my)) * Math.min(1, dt * 14);
}

/** Losstürmen: in Laufrichtung, sonst in Blickrichtung. */
export function dash(p: Body, inp: FairInput, power: number, pause: number, seconds = 0.26): boolean {
  if (p.cd > 0 || p.hit > 0) return false;
  if (Math.hypot(inp.mx, inp.my) > 0.2) p.a = Math.atan2(inp.mx, -inp.my);
  p.vx = Math.sin(p.a) * power;
  p.vz = Math.cos(p.a) * power;
  p.dash = seconds;
  p.cd = pause;
  return true;
}

/** Leute schieben sich auseinander; wer dasht, wirft den anderen um. Meldet jede Berührung. */
export function jostle(list: Body[], r: number, touch: (a: Body, b: Body, rammed: Body | null, power: number) => void, force = 8): void {
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      const d = Math.hypot(b.x - a.x, b.z - a.z) || 0.001;
      if (d >= r * 2 || Math.abs(a.y - b.y) > 1.3) continue;
      const nx = (b.x - a.x) / d;
      const nz = (b.z - a.z) / d;
      const over = (r * 2 - d) / 2;
      a.x -= nx * over;
      a.z -= nz * over;
      b.x += nx * over;
      b.z += nz * over;
      const ram = (from: Body, to: Body, s: number): Body | null => {
        if (from.dash <= 0 || to.hit > 0 || (from.vx * nx + from.vz * nz) * s < 2) return null;
        to.vx = nx * s * force;
        to.vz = nz * s * force;
        to.vy = Math.max(to.vy, 4);
        to.y += 0.01;
        to.hit = 0.65;
        to.dash = 0;
        from.vx *= 0.3;
        from.vz *= 0.3;
        from.dash = 0;
        return to;
      };
      const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
      // Beide stürmen aufeinander los: Der Schnellere gewinnt.
      const first = a.vx * nx + a.vz * nz >= -(b.vx * nx + b.vz * nz);
      const rammed = first ? (ram(a, b, 1) ?? ram(b, a, -1)) : (ram(b, a, -1) ?? ram(a, b, 1));
      touch(a, b, rammed, Math.abs(rel));
    }
  }
}

/** Fallen und auf der Höhe `floor` landen. Liefert die Wucht der Landung, sonst 0. */
export function fall(p: Body, dt: number, floor: number): number {
  if (p.y <= floor && p.vy <= 0) {
    p.y = floor;
    p.vy = 0;
    return 0;
  }
  p.vy -= GRAVITY * dt;
  p.y += p.vy * dt;
  if (p.y > floor || p.vy > 0) return 0;
  const v = -p.vy;
  p.y = floor;
  p.vy = 0;
  return v;
}

/** Stick-Eingabe eines Bots in Richtung (dx, dz). */
export function steer(out: FairInput, dx: number, dz: number, amount = 1): void {
  const l = Math.hypot(dx, dz);
  if (l < 0.05) return;
  out.mx = clamp((dx / l) * amount, -1, 1);
  out.my = clamp((-dz / l) * amount, -1, 1);
}
