// Trickschuss-Tore: schwebende Ringe als Abkürzung. Fliegt ein Ball in Pfeilrichtung hindurch (oder springt ein
// Spieler durch, z. B. vom Sprungpilz), schiesst ihn das Tor im hohen Bogen zur Landezone nahe der Fahne.
// Mit Propeller im Ring kommt nur durch, wer die Lücke zwischen den Flügeln trifft – sonst prallt der Ball ab.
// Dazu der Hochabschlag: Wer von einer schwebenden Insel (oder sonst hoch über dem Gelände) schlägt, schlägt weiter.

import { DEG2RAD } from '@krawall/shared';
import type { GateDef, Vec3 } from '@krawall/shared';
import type { BallSim } from './BallSim';
import type { PlayerSim } from './PlayerSim';
import type { SimWorld } from './SimWorld';

/** Halbe Breite eines Propellerflügels (m) und Radius der Nabe. */
const BLADE_HALF = 0.55;
const HUB = 0.7;
/** Brusthöhe eines Spielers über den Füssen. */
const PLAYER_CENTER = 0.9;

export interface GateInstance {
  index: number;
  def: GateDef;
  center: Vec3;
  /** Pfeilrichtung (waagrecht, Einheitsvektor). */
  nx: number;
  nz: number;
  /** Rechts in der Ringebene. */
  rx: number;
  rz: number;
  radius: number;
  blades: number;
  /** Umdrehungen pro Sekunde. */
  spin: number;
  /** Landepunkt (auf dem Boden). */
  target: Vec3;
}

export type GateCrossing = { gate: GateInstance; blocked: boolean; at: Vec3 } | null;

export class GateSystem {
  readonly gates: GateInstance[];
  /** Sperre nach einem Durchflug, damit derselbe Ball/Spieler nicht sofort wieder auslöst. */
  private readonly cooldown = new Map<string, number>();

  constructor(private readonly sim: SimWorld) {
    this.gates = (sim.hole.gates ?? []).map((def, index) => {
      const rot = def.rot * DEG2RAD;
      const nx = Math.sin(rot);
      const nz = Math.cos(rot);
      return {
        index,
        def,
        center: { x: def.x, y: def.y, z: def.z },
        nx,
        nz,
        rx: nz,
        rz: -nx,
        radius: def.radius,
        blades: def.blades ?? 0,
        spin: def.spin ?? 0.3,
        target: { x: def.target.x, y: sim.terrain.heightAt(def.target.x, def.target.z), z: def.target.z },
      };
    });
  }

  /** Drehwinkel des Propellers zur Zeit `time` (rad). */
  bladeAngle(gate: GateInstance, time = this.sim.time): number {
    return time * gate.spin * Math.PI * 2;
  }

  /**
   * Durchquert die Strecke a→b (in Pfeilrichtung) einen Ring? `size` = Radius des Körpers (Ball, Spieler).
   * blocked = von einem Propellerflügel oder der Nabe aufgehalten.
   */
  crossing(a: Vec3, b: Vec3, size: number): GateCrossing {
    for (const gate of this.gates) {
      const c = gate.center;
      const d0 = (a.x - c.x) * gate.nx + (a.z - c.z) * gate.nz;
      const d1 = (b.x - c.x) * gate.nx + (b.z - c.z) * gate.nz;
      if (!(d0 < 0 && d1 >= 0)) continue;
      const t = d0 / (d0 - d1);
      const at = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
      const u = (at.x - c.x) * gate.rx + (at.z - c.z) * gate.rz;
      const v = at.y - c.y;
      const rho = Math.hypot(u, v);
      if (rho > gate.radius - size * 0.5) continue;
      let blocked = false;
      if (gate.blades > 0) {
        if (rho < HUB + size) blocked = true;
        else {
          const phi = Math.atan2(v, u);
          const base = this.bladeAngle(gate);
          for (let k = 0; k < gate.blades && !blocked; k++) {
            const diff = phi - (base + (k * Math.PI * 2) / gate.blades);
            // Abstand des Punkts zur Mittellinie des Flügels (nur die Seite, auf der der Flügel liegt).
            if (Math.cos(diff) > 0 && Math.abs(Math.sin(diff)) * rho < BLADE_HALF + size) blocked = true;
          }
        }
      }
      return { gate, blocked, at };
    }
    return null;
  }

  /**
   * Abwurf von `from` zur Landezone: hoher Bogen (Scheitel `arc` m über dem höheren Ende) unter der Schwerkraft
   * `gravity`. Liefert die Startgeschwindigkeit.
   */
  launchVelocity(gate: GateInstance, from: Vec3, gravity: number, arc = 14): Vec3 {
    const target = gate.target;
    const apex = Math.max(from.y, target.y) + arc;
    const vy = Math.sqrt(2 * gravity * (apex - from.y));
    const flight = vy / gravity + Math.sqrt((2 * (apex - target.y)) / gravity);
    const dx = target.x - from.x;
    const dz = target.z - from.z;
    return { x: dx / flight, y: vy, z: dz / flight };
  }

  /** Nach dem Physikschritt: Bälle durch die Tore schicken (oder abprallen lassen). */
  stepBalls(dt: number): void {
    if (this.gates.length === 0) return;
    this.tickCooldowns(dt);
    for (const ball of this.sim.balls) {
      if (ball.phase !== 'moving') continue;
      const key = `b:${ball.ownerId}`;
      if (this.cooldown.has(key)) continue;
      const hit = this.crossing(ball.prevPos, ball.pos, ball.radius);
      if (!hit) continue;
      this.cooldown.set(key, 0.4);
      if (hit.blocked) this.bounceBall(ball, hit.gate);
      else this.launchBall(ball, hit.gate, hit.at);
    }
  }

  private bounceBall(ball: BallSim, gate: GateInstance): void {
    const v = ball.vel;
    const vn = v.x * gate.nx + v.z * gate.nz;
    ball.redirect({ x: (v.x - 2 * vn * gate.nx) * 0.45, y: Math.max(1.5, v.y * 0.45), z: (v.z - 2 * vn * gate.nz) * 0.45 }, ball.prevPos);
    this.sim.emit({ type: 'gate', action: 'block', index: gate.index, playerId: ball.ownerId, who: 'ball', pos: { ...ball.prevPos } });
  }

  private launchBall(ball: BallSim, gate: GateInstance, at: Vec3): void {
    const vel = this.launchVelocity(gate, at, this.sim.bal.world.gravity, 16);
    ball.redirect(vel, null, true);
    this.sim.emit({ type: 'gate', action: 'pass', index: gate.index, playerId: ball.lastHitBy ?? ball.ownerId, who: 'ball', pos: at });
  }

  /** Nach den Spielerschritten: Wer durch einen Ring springt, wird zur Landezone geschossen. */
  stepPlayers(): void {
    if (this.gates.length === 0) return;
    for (const player of this.sim.players) {
      if (player.mode !== 'normal' || player.riding || player.grounded) continue;
      const key = `p:${player.id}`;
      if (this.cooldown.has(key)) continue;
      const a = { x: player.prevPos.x, y: player.prevPos.y + PLAYER_CENTER, z: player.prevPos.z };
      const b = { x: player.pos.x, y: player.pos.y + PLAYER_CENTER, z: player.pos.z };
      const hit = this.crossing(a, b, 0.3);
      if (!hit || hit.blocked) continue;
      this.cooldown.set(key, 1);
      this.launchPlayer(player, hit.gate, hit.at);
    }
  }

  private launchPlayer(player: PlayerSim, gate: GateInstance, at: Vec3): void {
    const from = { x: at.x, y: at.y - PLAYER_CENTER, z: at.z };
    const vel = this.launchVelocity(gate, from, this.sim.bal.player.gravity, 10);
    player.launch(vel.x, vel.y, vel.z);
    this.sim.emit({ type: 'gate', action: 'pass', index: gate.index, playerId: player.id, who: 'player', pos: at });
  }

  private tickCooldowns(dt: number): void {
    for (const [key, left] of this.cooldown) {
      if (left - dt <= 0) this.cooldown.delete(key);
      else this.cooldown.set(key, left - dt);
    }
  }

  /**
   * Hochabschlag: Liegt der Ball deutlich über dem Gelände (schwebende Insel, hohe Plattform), fliegt der Schlag
   * weiter. Liefert den Faktor auf die Schlagkraft (1 = kein Bonus).
   */
  highTeeBonus(ball: BallSim): number {
    const sim = this.sim;
    const below = sim.terrain.heightAt(ball.pos.x, ball.pos.z);
    const water = sim.hole.waterLevel;
    const ground = water !== null ? Math.max(below, water) : below;
    return ball.pos.y - ground >= sim.bal.shot.highTeeMinHeight ? sim.bal.shot.highTeeBoost : 1;
  }
}
