// Ball: Rapier-Starrkörper (Kollision, Flug, Abprall an Objekten) plus eigene Regeln für
// Rollwiderstand, Aufsetzen je Untergrund, Loch (Einlochen/Lip-out) und Gefahrenzonen.

import { DEG2RAD, lerp } from '@krawall/shared';
import type { BallPhase, PlayerId, SurfaceType, Vec3 } from '@krawall/shared';
import { BALL_GROUPS, RAPIER } from './physics';
import type { SimWorld } from './SimWorld';

/** Ab diesem Tempo gilt ein ruhender Ball als angestossen. */
const WAKE_SPEED = 0.6;

const ZERO = { x: 0, y: 0, z: 0 } as const;

export class BallSim {
  readonly radius: number;
  readonly pos: Vec3;
  readonly prevPos: Vec3;
  readonly vel: Vec3 = { x: 0, y: 0, z: 0 };
  /** Drehung als Quaternion (nur für die Darstellung). */
  readonly rot = { x: 0, y: 0, z: 0, w: 1 };
  phase: BallPhase = 'resting';
  grounded = false;
  surface: SurfaceType | null = null;
  /** Seitendrall: Querbeschleunigung in der Luft (m/s², + = nach rechts). */
  sideAccel = 0;
  lastHitBy: PlayerId | null = null;
  speed = 0;
  /** Feuerball (Feuerschläger): bis zum ersten Aufprall unterwegs. */
  fireball: { by: PlayerId; homing: number; radius: number; ko: number } | null = null;
  /** Turbo-Flug aus einem Trickschuss-Tor: kein Wind bis zum ersten Aufsetzen. */
  noWind = false;

  private readonly body: RAPIER.RigidBody;
  private readonly velBefore: Vec3 = { x: 0, y: 0, z: 0 };
  private lipCooldown = 0;
  private restTimer = 0;

  constructor(
    private readonly sim: SimWorld,
    readonly ownerId: PlayerId,
    x: number,
    y: number,
    z: number,
  ) {
    const b = sim.bal.ball;
    this.radius = b.radius;
    this.pos = { x, y, z };
    this.prevPos = { x, y, z };
    this.body = sim.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).setCcdEnabled(true).setCanSleep(true),
    );
    sim.world.createCollider(
      RAPIER.ColliderDesc.ball(b.radius)
        .setMass(b.mass)
        // Reibung 0: Rollen und Bremsen regelt postStep(), nicht der Löser.
        .setFriction(0)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
        // Restitution 1 * Multiply: Es gilt der Wert des getroffenen Objekts
        // (Terrain 0 -> Aufsetzen regeln wir selbst, Wände/Objekte 0.5).
        .setRestitution(1)
        .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Multiply)
        .setCollisionGroups(BALL_GROUPS),
      this.body,
    );
    this.place(x, y, z);
  }

  /** Körper aus der Physikwelt entfernen. */
  dispose(): void {
    this.sim.world.removeRigidBody(this.body);
  }

  /**
   * Ball prallt an einem Spieler ab: waagrecht an der Normale (nx, nz) gespiegelt, mit Tempoverlust.
   * (Bälle und Spieler stossen sich in der Physik nicht – Treffer wertet die Spiellogik aus.)
   */
  deflect(nx: number, nz: number, keep: number): void {
    const v = this.body.linvel();
    const dot = v.x * nx + v.z * nz;
    const rx = dot < 0 ? v.x - 2 * dot * nx : v.x;
    const rz = dot < 0 ? v.z - 2 * dot * nz : v.z;
    this.body.setLinvel({ x: rx * keep, y: Math.abs(v.y) * keep, z: rz * keep }, true);
    this.sideAccel = 0;
  }

  /** Schlag: setzt den Ball in Bewegung. */
  launch(velocity: Vec3, sideAccel: number, by: PlayerId): void {
    if (this.phase === 'holed' || this.phase === 'respawning') return;
    this.fireball = null;
    this.noWind = false;
    this.phase = 'moving';
    this.sideAccel = sideAccel;
    this.lastHitBy = by;
    this.restTimer = 0;
    this.lipCooldown = 0;
    this.body.wakeUp();
    this.body.setLinvel(velocity, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  /** Anschubsen (Cart, XXL-Brezel, Explosion): ruhende Bälle kommen ins Rollen, der Schütze bleibt derselbe. */
  push(vx: number, vy: number, vz: number): void {
    if (this.phase === 'holed' || this.phase === 'respawning') return;
    const v = this.phase === 'moving' ? this.body.linvel() : { x: 0, y: 0, z: 0 };
    this.phase = 'moving';
    this.restTimer = 0;
    this.body.wakeUp();
    this.body.setLinvel({ x: v.x + vx, y: Math.max(v.y, 0) + vy, z: v.z + vz }, true);
  }

  /**
   * Trickschuss-Tor: neue Flugbahn setzen (Schütze bleibt). `at` = dorthin zurücksetzen (Abprall am Propeller).
   * `clean` = ohne Drall und ohne Feuerball weiter (der Turbo-Flug soll genau in der Landezone ankommen).
   */
  redirect(velocity: Vec3, at: Vec3 | null, clean = false): void {
    if (this.phase === 'holed' || this.phase === 'respawning') return;
    if (at) {
      this.body.setTranslation(at, true);
      this.pos.x = at.x;
      this.pos.y = at.y;
      this.pos.z = at.z;
    }
    if (clean) {
      this.sideAccel = 0;
      this.fireball = null;
      this.noWind = true;
    }
    this.phase = 'moving';
    this.restTimer = 0;
    this.body.wakeUp();
    this.body.setLinvel(velocity, true);
    this.setVel(velocity.x, velocity.y, velocity.z);
  }

  /** Ball verschwindet bis zum Neusetzen am Checkpoint. */
  beginRespawn(): void {
    this.fireball = null;
    if (this.phase === 'holed') return;
    this.phase = 'respawning';
    this.body.setEnabled(false);
    this.setVel(0, 0, 0);
  }

  /** Ball ruhend an eine neue Stelle setzen. */
  place(x: number, y: number, z: number): void {
    this.body.setEnabled(true);
    this.body.setTranslation({ x, y, z }, true);
    this.pos.x = this.prevPos.x = x;
    this.pos.y = this.prevPos.y = y;
    this.pos.z = this.prevPos.z = z;
    this.sideAccel = 0;
    const hit = this.sim.probeGround(x, y, z, this.radius * 1.6);
    this.grounded = hit !== null;
    this.surface = hit ? hit.surface : null;
    this.rest();
  }

  private rest(): void {
    this.phase = 'resting';
    this.restTimer = 0;
    this.sideAccel = 0;
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    this.body.sleep();
    this.setVel(0, 0, 0);
  }

  private setVel(x: number, y: number, z: number): void {
    this.vel.x = x;
    this.vel.y = y;
    this.vel.z = z;
    this.speed = Math.hypot(x, y, z);
  }

  /** Vor dem Physikschritt: Luftkräfte anwenden und Geschwindigkeit für die Aufprall-Erkennung merken. */
  preStep(dt: number): void {
    if (this.phase !== 'moving') return;
    const v = this.body.linvel();
    const fire = this.fireball;
    if (fire && !this.grounded) {
      // Feuerball: Die Flugrichtung dreht langsam aufs Loch zu (Tempo bleibt), Wind und Drall gibt es nicht.
      const hp = this.sim.holePos;
      const h = Math.hypot(v.x, v.z);
      if (h > 1) {
        const want = Math.atan2(hp.x - this.pos.x, hp.z - this.pos.z);
        const now = Math.atan2(v.x, v.z);
        let diff = want - now;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const turn = Math.max(-fire.homing * dt, Math.min(fire.homing * dt, diff));
        v.x = Math.sin(now + turn) * h;
        v.z = Math.cos(now + turn) * h;
        this.body.setLinvel(v, true);
      }
      this.velBefore.x = v.x;
      this.velBefore.y = v.y;
      this.velBefore.z = v.z;
      return;
    }
    // Wind schiebt nur in der Luft – rollende Bälle bleiben berechenbar.
    const wind = this.sim.wind;
    if (!this.grounded && wind.strength > 0 && !this.noWind) {
      const a = wind.strength * this.sim.bal.wind.accelPerStrength * dt;
      v.x += Math.sin(wind.dir) * a;
      v.z += Math.cos(wind.dir) * a;
      this.body.setLinvel(v, true);
    }
    if (!this.grounded && this.sideAccel !== 0) {
      const h = Math.hypot(v.x, v.z);
      if (h > 1) {
        // Rechts-Vektor zur Flugrichtung (sin, cos) ist (-cos, sin).
        const rx = -v.z / h;
        const rz = v.x / h;
        v.x += rx * this.sideAccel * dt;
        v.z += rz * this.sideAccel * dt;
        this.body.setLinvel(v, true);
      }
    }
    this.velBefore.x = v.x;
    this.velBefore.y = v.y;
    this.velBefore.z = v.z;
  }

  /** Nach dem Physikschritt: Zustand lesen, Boden-, Loch- und Gefahren-Regeln anwenden. */
  postStep(dt: number): void {
    const sim = this.sim;
    const pos = this.pos;
    this.prevPos.x = pos.x;
    this.prevPos.y = pos.y;
    this.prevPos.z = pos.z;
    if (this.phase === 'holed' || this.phase === 'respawning') return;

    if (this.phase === 'resting') {
      // Auf einer beweglichen Plattform fährt der liegende Ball mit.
      if (sim.movers.length > 0) {
        const mover = sim.moverUnder(pos.x, pos.y - this.radius, pos.z);
        if (mover) {
          pos.x += mover.delta.x;
          pos.y += mover.delta.y;
          pos.z += mover.delta.z;
          this.body.setTranslation(pos, false);
        }
      }
      if (this.body.isSleeping()) return;
      // Rapier weckt Körper auch nach blossem Umsetzen. Nur ein echter Stoss (anderer Ball, Cart)
      // bringt den Ball wieder ins Rollen; alles andere legen wir sofort wieder schlafen.
      const lv = this.body.linvel();
      if (Math.hypot(lv.x, lv.y, lv.z) < WAKE_SPEED) {
        this.rest();
        return;
      }
      this.phase = 'moving';
    }

    const t = this.body.translation();
    pos.x = t.x;
    pos.y = t.y;
    pos.z = t.z;
    const q = this.body.rotation();
    this.rot.x = q.x;
    this.rot.y = q.y;
    this.rot.z = q.z;
    this.rot.w = q.w;

    const b = sim.bal.ball;
    const v = this.body.linvel();
    let changed = false;

    const hit = sim.probeGround(pos.x, pos.y, pos.z, this.radius * 1.6);
    this.grounded = hit !== null;
    this.surface = hit ? hit.surface : null;

    if (hit) {
      const n = hit.normal;
      const surf = sim.bal.surfaces[hit.surface];
      const before = this.velBefore;
      const vnBefore = before.x * n.x + before.y * n.y + before.z * n.z;

      if (vnBefore < -b.bounceMinSpeed) {
        // Aufsetzen: Vorwärtsanteil bleibt je nach Untergrund erhalten, Rest springt zurück.
        let out = -vnBefore * surf.bounce;
        if (out < b.minBounceOut) out = 0;
        // Steile Aufschläge (Lob) verlieren mehr Vorwärtstempo als flache – der Ball "beisst".
        const speedBefore = Math.hypot(before.x, before.y, before.z);
        const keep = surf.impactKeep * (1 - b.steepImpactLoss * (-vnBefore / speedBefore));
        v.x = (before.x - vnBefore * n.x) * keep + n.x * out;
        v.y = (before.y - vnBefore * n.y) * keep + n.y * out;
        v.z = (before.z - vnBefore * n.z) * keep + n.z * out;
        this.sideAccel *= b.spinKeepOnBounce;
        this.restTimer = 0;
        this.noWind = false;
        changed = true;
        if (this.fireball) {
          // Feuerball schlägt ein: Feuerring schleudert alle in der Nähe weg.
          const fire = this.fireball;
          this.fireball = null;
          const exclude = new Set<PlayerId>([fire.by]);
          const victims = sim.items.blast({ ...pos }, fire.radius, fire.ko, fire.by, 'duesendriver', exclude);
          sim.emit({ type: 'explosion', pos: { ...pos }, radius: fire.radius, playerId: fire.by, victims, fire: true });
        }
        sim.emit({ type: 'bounce', playerId: this.ownerId, surface: hit.surface, speed: -vnBefore, pos: { ...pos } });
      } else {
        // Rollen auf einer beweglichen Plattform: Reibung wirkt relativ zur Plattform.
        const mover = sim.movers.length > 0 ? sim.moverUnder(pos.x, pos.y - this.radius, pos.z) : null;
        const mv = mover ? mover.vel : ZERO;
        v.x -= mv.x;
        v.y -= mv.y;
        v.z -= mv.z;
        const vn = v.x * n.x + v.y * n.y + v.z * n.z;
        if (vn < 0.5) {
          // Rollen: konstante + tempoabhängige Verzögerung entlang der Bodenfläche.
          const tx = v.x - vn * n.x;
          const ty = v.y - vn * n.y;
          const tz = v.z - vn * n.z;
          const s = Math.hypot(tx, ty, tz);
          const s2 = Math.max(0, s - (surf.rollDecel + surf.rollDrag * s) * dt);
          const k = s > 1e-6 ? s2 / s : 0;
          v.x = tx * k + vn * n.x;
          v.y = ty * k + vn * n.y;
          v.z = tz * k + vn * n.z;
          changed = true;
          // Drehung passend zum Rollen (nur Optik, Reibung ist 0).
          this.body.setAngvel(
            {
              x: (n.y * tz - n.z * ty) * (k / this.radius),
              y: (n.z * tx - n.x * tz) * (k / this.radius),
              z: (n.x * ty - n.y * tx) * (k / this.radius),
            },
            true,
          );

          // Liegenbleiben: langsam genug und der Hang ist flacher als der Rollwiderstand.
          const slopeAccel = sim.bal.world.gravity * Math.sqrt(Math.max(0, 1 - n.y * n.y));
          if (s2 < b.restSpeed && slopeAccel < surf.rollDecel) this.restTimer += dt;
          else this.restTimer = 0;
        }
        v.x += mv.x;
        v.y += mv.y;
        v.z += mv.z;
        if (mover) changed = true;
      }
    } else {
      this.restTimer = 0;
    }

    // Sprungpilz: Der Ball hüpft hoch und behält sein Tempo nach vorn.
    const pad = sim.pads.length > 0 ? sim.padUnder(pos.x, pos.y - this.radius, pos.z) : null;
    if (pad && v.y < sim.bal.pads.ballUp * 0.5) {
      v.y = sim.bal.pads.ballUp;
      this.restTimer = 0;
      changed = true;
      sim.emit({ type: 'pad', playerId: this.ownerId, index: pad.index, pos: { ...pos }, who: 'ball' });
    }

    if (this.lipCooldown > 0) this.lipCooldown -= dt;
    if (this.checkHole(v)) return;
    if (this.checkHazards()) return;

    if (this.restTimer >= b.restTime) {
      this.rest();
      return;
    }
    if (changed) this.body.setLinvel(v, true);
    this.setVel(v.x, v.y, v.z);
  }

  /** Über dem Loch: langsam genug = eingelocht, sonst Lip-out. Liefert true, wenn eingelocht. */
  private checkHole(v: Vec3): boolean {
    const sim = this.sim;
    const h = sim.bal.hole;
    const hp = sim.holePos;
    const pos = this.pos;
    const dist = Math.hypot(pos.x - hp.x, pos.z - hp.z);
    const height = pos.y - hp.y;
    if (dist > h.radius || height < -0.2 || height > this.radius + 0.45) return false;

    const speed = Math.hypot(v.x, v.y, v.z);
    if (speed < h.captureSpeed) {
      this.phase = 'holed';
      this.body.setEnabled(false);
      pos.x = hp.x;
      pos.y = hp.y - this.radius * 0.4;
      pos.z = hp.z;
      this.setVel(0, 0, 0);
      sim.onBallHoled(this);
      return true;
    }

    if (this.lipCooldown <= 0) {
      // Lip-out: Ball wird abgelenkt, verliert Tempo und hüpft kurz.
      this.lipCooldown = h.lipOutCooldown;
      const angle = lerp(h.lipOutDeflectDeg[0], h.lipOutDeflectDeg[1], sim.rng()) * DEG2RAD * (sim.rng() < 0.5 ? -1 : 1);
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      const vx = (v.x * c - v.z * s) * h.lipOutSpeedKeep;
      const vz = (v.x * s + v.z * c) * h.lipOutSpeedKeep;
      v.x = vx;
      v.y = h.lipOutHop;
      v.z = vz;
      this.body.setLinvel(v, true);
      sim.emit({ type: 'lipOut', playerId: this.ownerId, pos: { ...pos } });
    }
    return false;
  }

  /** Wasser, Abgrund, Aus. Liefert true, wenn der Ball zurückgesetzt wird. */
  private checkHazards(): boolean {
    const sim = this.sim;
    const hole = sim.hole;
    const pos = this.pos;
    if (
      hole.waterLevel !== null &&
      pos.y - this.radius < hole.waterLevel - sim.bal.respawn.ballWaterDepth
    ) {
      sim.onHazard(this.ownerId, 'water', 'ball');
      return true;
    }
    if (pos.y < hole.killY) {
      sim.onHazard(this.ownerId, 'abyss', 'ball');
      return true;
    }
    if (!sim.terrain.inBounds(pos.x, pos.z)) {
      sim.onHazard(this.ownerId, 'outOfBounds', 'ball');
      return true;
    }
    return false;
  }
}
