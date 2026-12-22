// Haltung der Figuren in den Action-Spielen: laufen, springen, losstürmen, umfallen.

import * as THREE from 'three';
import type { Body } from '../games/body';
import type { Figure } from '../stage/Figure';
import { painted } from '../stage/build';
import { damp } from './View';

export const TEAMS = ['#e5402f', '#2b78d8'];
const land = new WeakMap<Figure, { vy: number; squash: number; roll: number }>();

export interface Pose {
  win?: boolean;
  /** Höhe des Bodens unter der Figur. */
  floor?: number;
  /** In der Luft (sonst aus der Höhe geschätzt). */
  air?: boolean;
  /** Arme macht die Ansicht selbst. */
  arms?: boolean;
}

export function act(f: Figure, p: Body, dt: number, time: number, o: Pose = {}): void {
  const k = land.get(f) ?? { vy: 0, squash: 0, roll: 0 };
  land.set(f, k);
  const air = o.air ?? p.y > (o.floor ?? 0) + 0.06;
  if (k.vy < -5 && !air) k.squash = Math.min(0.32, -k.vy * 0.022);
  k.vy = air ? p.vy : 0;
  k.squash = damp(k.squash, 0, 11, dt);
  f.root.position.set(p.x, p.y, p.z);
  f.root.rotation.order = 'YXZ';
  f.root.rotation.y = p.a;
  const v = Math.hypot(p.vx, p.vz);
  if (o.win) f.walk(0, 'jubel');
  else if (p.hit > 0 || air) f.walk(0);
  else f.walk(v);
  f.update(dt);
  f.mouth(p.hit > 0 || p.dash > 0 || (air && p.vy < -8));
  // Umgerempelt: Die Figur überschlägt sich fast und zappelt.
  k.roll = damp(k.roll, p.hit > 0 ? 1 : 0, p.hit > 0 ? 16 : 9, dt);
  f.root.rotation.x = p.dash > 0 ? 0.6 : air && p.hit <= 0 ? 0.16 : Math.min(0.14, v * 0.016) - k.roll * 0.95;
  f.root.rotation.z = k.roll * Math.sin(time * 17) * 0.22;
  const stretch = air ? Math.min(0.12, Math.abs(p.vy) * 0.012) : 0;
  f.body.scale.setScalar(f.size);
  f.body.scale.y *= 1 - k.squash + stretch;
  if (o.arms) return;
  if (p.hit > 0) {
    f.arm('L', [0.9, 0.7 + Math.sin(time * 24) * 0.4, 0.2], 1);
    f.arm('R', [-0.9, 0.7 + Math.cos(time * 24) * 0.4, 0.2], 1);
  } else if (p.dash > 0) {
    f.arm('L', [0.5, 0.1, 1], 0.95);
    f.arm('R', [-0.5, 0.1, 1], 0.95);
  } else if (air) {
    f.arm('L', [0.9, 0.75, 0.1], 0.9);
    f.arm('R', [-0.9, 0.75, 0.1], 0.9);
  }
}

/** Halstuch in der Teamfarbe. */
export function scarf(f: Figure, team: number): void {
  const m = painted(new THREE.TorusGeometry(0.235, 0.075, 8, 22).rotateX(Math.PI / 2).scale(1, 0.8, 0.9), TEAMS[team], { finish: 'stoff' });
  m.position.y = 0.86 * f.size;
  m.scale.setScalar(f.size / 1.12);
  f.root.add(m);
}
