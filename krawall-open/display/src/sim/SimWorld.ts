// Die Simulation eines Lochs: Physikwelt, Terrain, Objekte, Spieler und Bälle.
// Host-autoritativ und ohne Grafik – läuft im Browser genauso wie im Node-Test.

import { DEG2RAD, ITEMS_BY_ID, angleDiff as angleOf, buildTerrain, generateScatter, moverPosition, mulberry32, teePosition } from '@krawall/shared';
import type { Balancing, HoleDef, InteractKind, MoverDef, PlayerId, ScatterInstance, SurfaceType, Terrain, Vec3, WindState } from '@krawall/shared';
import { BallSim } from './BallSim';
import { CartSystem } from './CartSystem';
import { GateSystem } from './GateSystem';
import { ItemSystem } from './ItemSystem';
import { GROUND_QUERY, RAPIER, STATIC_GROUPS } from './physics';
import { PlayerSim } from './PlayerSim';
import { idleIntent } from './types';
import type { GroundHit, HazardReason, HitCause, HitKind, HitResult, KoLevel, PlayerIntent, SimEvent } from './types';

/** Ein Treffer auf einen Spieler: wer, womit, wie stark (Knockout-Stufe), in welche Richtung er fliegt. */
export interface HitSpec {
  by: PlayerId | null;
  cause: HitCause;
  kind: HitKind;
  ko: KoLevel;
  dirX: number;
  dirZ: number;
}

/** Knockout-Stufe aus einem Zahlenwert der Daten (1–3). */
export function koLevel(value: number | undefined): KoLevel {
  return Math.max(1, Math.min(3, Math.round(value ?? 1))) as KoLevel;
}

/** Abstand Spieler -> Ball beim Abschlag und nach einem Reset. */
const BALL_AHEAD = 1.3;

/** Bewegliche Plattform zur Laufzeit. `prev` = Lage vor diesem Schritt (dort steht der Kollider noch). */
export interface MoverInstance {
  index: number;
  def: MoverDef;
  body: RAPIER.RigidBody;
  prev: Vec3;
  pos: Vec3;
  /** Weg in diesem Schritt (m) und Tempo (m/s). */
  delta: Vec3;
  vel: Vec3;
  /** Halbe Kantenlängen und Drehung. */
  half: Vec3;
  cos: number;
  sin: number;
}

export interface PadInstance {
  /** Index in hole.props (für die Grafik). */
  index: number;
  x: number;
  z: number;
  top: number;
  r: number;
  dirX: number;
  dirZ: number;
  forward: number;
  up: number;
}

export class SimWorld {
  readonly world: RAPIER.World;
  readonly characterController: RAPIER.KinematicCharacterController;
  readonly terrain: Terrain;
  readonly scatter: ScatterInstance[];
  /** Mittelpunkt des Lochs auf Höhe des Grüns. */
  readonly holePos: Vec3;
  readonly checkpoints: Vec3[];
  /** Sprungpilze des Lochs: Oberkante, Radius und Abwurf (Richtung schon als Vektor). */
  readonly pads: PadInstance[] = [];
  /** Bewegliche Plattformen (Flösse, schwebende Platten). */
  readonly movers: MoverInstance[] = [];
  /** Kollider, die Bots und Rettungs-Checks nicht als festen Boden zählen (Plattformen, Inseln). */
  private readonly floatingColliders = new Set<number>();
  /** Plattform-Kollider: für den Charakter-Controller unsichtbar – das Tragen übernimmt moverSupport(). */
  private readonly moverColliders = new Set<number>();
  /** Filter für den Charakter-Controller: alles ausser Plattformen. */
  readonly kccFilter = (collider: RAPIER.Collider): boolean => !this.moverColliders.has(collider.handle);
  readonly players: PlayerSim[] = [];
  readonly balls: BallSim[] = [];
  /** Ereignisse seit dem letzten Leeren; der Aufrufer holt sie mit drainEvents(). */
  private events: SimEvent[] = [];
  readonly rng: () => number;
  /** Sekunden seit Lochstart. */
  time = 0;
  /** Erwartete Spielerzahl (für die Verteilung der Startplätze). */
  slotCount = 1;
  /** Item-Boxen, Inventar und Item-Wirkungen. */
  readonly items: ItemSystem;
  /** Golfcarts (Item Caddy-Karre). */
  readonly carts: CartSystem;
  /** Trickschuss-Tore und Hochabschlag. */
  readonly gates: GateSystem;
  /** Wind dieses Lochs: schiebt Bälle in der Luft. */
  wind: WindState = { dir: 0, strength: 0 };
  /** Lobby-Option: Schlägerschwung erlaubt. */
  meleeEnabled = true;
  /** Modus Teams: Team jedes Spielers. Leer = jeder gegen jeden. */
  readonly teamOf = new Map<PlayerId, number>();
  /** Modus Teams: Treffer auf Mitspieler zählen. */
  friendlyFire = true;
  private readonly rayDir = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });

  private readonly terrainHandle: number;
  private readonly surfaceByCollider = new Map<number, SurfaceType>();
  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  private readonly idle = idleIntent();

  constructor(
    readonly hole: HoleDef,
    readonly bal: Balancing,
    seed = 1,
  ) {
    this.rng = mulberry32(seed);
    this.world = new RAPIER.World({ x: 0, y: -bal.world.gravity, z: 0 });

    // Terrain als Dreiecksnetz – dieselbe Geometrie wie die Grafik.
    this.terrain = buildTerrain(hole);
    const mesh = this.terrain.buildMesh();
    const terrainCollider = this.world.createCollider(
      RAPIER.ColliderDesc.trimesh(mesh.vertices, mesh.indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setRestitution(0)
        .setCollisionGroups(STATIC_GROUPS),
    );
    this.terrainHandle = terrainCollider.handle;

    for (const [index, prop] of hole.props.entries()) {
      const y = this.propCenterY(prop);
      if (prop.type === 'pad') {
        const dir = (prop.rot ?? 0) * DEG2RAD;
        this.pads.push({
          index,
          x: prop.x,
          z: prop.z,
          top: y + prop.size[1] / 2,
          r: prop.size[0],
          dirX: Math.sin(dir),
          dirZ: Math.cos(dir),
          forward: prop.launch?.[0] ?? bal.pads.forward,
          up: prop.launch?.[1] ?? bal.pads.up,
        });
        // Kein fester Körper: Der Pilz ist eine Auslösefläche auf dem Boden, Bälle rollen ungehindert drauf.
        continue;
      }
      const yaw = (prop.rot ?? 0) * DEG2RAD;
      const pitch = (prop.pitch ?? 0) * DEG2RAD;
      const desc =
        prop.type === 'box'
          ? RAPIER.ColliderDesc.cuboid(prop.size[0] / 2, prop.size[1] / 2, prop.size[2] / 2)
          : RAPIER.ColliderDesc.cylinder(prop.size[1] / 2, prop.size[0]);
      // Euler-Reihenfolge YXZ wie in der Grafik: erst Neigung, dann Drehung um Y.
      const cy = Math.cos(yaw / 2);
      const sy = Math.sin(yaw / 2);
      const cx = Math.cos(pitch / 2);
      const sx = Math.sin(pitch / 2);
      desc
        .setTranslation(prop.x, y, prop.z)
        .setRotation({ x: cy * sx, y: sy * cx, z: -sy * sx, w: cy * cx })
        .setRestitution(bal.ball.wallRestitution)
        .setCollisionGroups(STATIC_GROUPS);
      const collider = this.world.createCollider(desc);
      this.surfaceByCollider.set(collider.handle, prop.surface);
      if (prop.type === 'island') this.floatingColliders.add(collider.handle);
    }

    // Bewegliche Plattformen: kinematische Körper, die jeden Schritt auf ihre Bahn gesetzt werden.
    for (const [index, def] of (hole.movers ?? []).entries()) {
      const start = moverPosition(def, 0);
      const yaw = (def.rot ?? 0) * DEG2RAD;
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased()
          .setTranslation(start.x, start.y, start.z)
          .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }),
      );
      const collider = this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(def.size[0] / 2, def.size[1] / 2, def.size[2] / 2)
          .setRestitution(bal.ball.wallRestitution)
          .setCollisionGroups(STATIC_GROUPS),
        body,
      );
      this.surfaceByCollider.set(collider.handle, def.surface);
      this.floatingColliders.add(collider.handle);
      this.moverColliders.add(collider.handle);
      this.movers.push({
        index,
        def,
        body,
        prev: { ...start },
        pos: { ...start },
        delta: { x: 0, y: 0, z: 0 },
        vel: { x: 0, y: 0, z: 0 },
        half: { x: def.size[0] / 2, y: def.size[1] / 2, z: def.size[2] / 2 },
        cos: Math.cos(yaw),
        sin: Math.sin(yaw),
      });
    }

    this.scatter = generateScatter(hole, this.terrain);
    for (const s of this.scatter) {
      const desc =
        s.kind === 'tree'
          ? RAPIER.ColliderDesc.cylinder(2.5, 0.32 * s.scale).setTranslation(s.x, s.y + 2.3, s.z)
          : RAPIER.ColliderDesc.ball(0.85 * s.scale).setTranslation(s.x, s.y + 0.2 * s.scale, s.z);
      desc.setRestitution(bal.ball.wallRestitution).setCollisionGroups(STATIC_GROUPS);
      this.surfaceByCollider.set(this.world.createCollider(desc).handle, s.kind === 'tree' ? 'wood' : 'rock');
    }

    const p = bal.player;
    this.characterController = this.world.createCharacterController(0.03);
    this.characterController.setUp({ x: 0, y: 1, z: 0 });
    this.characterController.setMaxSlopeClimbAngle(p.maxSlopeDeg * DEG2RAD);
    this.characterController.setMinSlopeSlideAngle(p.maxSlopeDeg * DEG2RAD);
    this.characterController.enableAutostep(p.stepHeight, 0.2, false);
    this.characterController.enableSnapToGround(0.3);

    // Einmal schrittweise rechnen, damit Abfragen (Strahlen) die neuen Kollider kennen.
    this.world.timestep = 1 / 60;
    this.world.step();

    this.holePos = { x: hole.hole.x, y: this.groundY(hole.hole.x, hole.hole.z), z: hole.hole.z };
    this.checkpoints = hole.checkpoints.map((c) => ({ x: c.x, y: this.groundY(c.x, c.z), z: c.z }));
    this.items = new ItemSystem(this);
    this.carts = new CartSystem(this);
    this.gates = new GateSystem(this);
  }

  /** Plattformen auf ihre Bahn setzen; Spieler und ruhende Bälle darauf fahren mit (über `delta`). */
  private moveMovers(dt: number): void {
    for (const m of this.movers) {
      m.prev.x = m.pos.x;
      m.prev.y = m.pos.y;
      m.prev.z = m.pos.z;
      const next = moverPosition(m.def, this.time);
      m.pos.x = next.x;
      m.pos.y = next.y;
      m.pos.z = next.z;
      m.delta.x = next.x - m.prev.x;
      m.delta.y = next.y - m.prev.y;
      m.delta.z = next.z - m.prev.z;
      m.vel.x = m.delta.x / dt;
      m.vel.y = m.delta.y / dt;
      m.vel.z = m.delta.z / dt;
      m.body.setNextKinematicTranslation(next);
    }
  }

  /**
   * Plattform, auf der dieser Punkt (Füsse bzw. Ballunterkante) gerade steht – gemessen an ihrer Lage vor dem
   * laufenden Schritt, also dort, wo ihr Kollider noch ist. Sonst null.
   */
  moverUnder(x: number, y: number, z: number): MoverInstance | null {
    for (const m of this.movers) {
      const top = m.prev.y + m.half.y;
      if (y < top - 0.35 || y > top + 0.45) continue;
      const dx = x - m.prev.x;
      const dz = z - m.prev.z;
      // In die Plattform drehen (Yaw um Y: lokales x = cos·dx − sin·dz).
      const lx = m.cos * dx - m.sin * dz;
      const lz = m.sin * dx + m.cos * dz;
      if (Math.abs(lx) <= m.half.x + 0.2 && Math.abs(lz) <= m.half.z + 0.2) return m;
    }
    return null;
  }

  /**
   * Plattform, die Füsse auffängt, die sich in diesem Schritt von yStart nach yEnd bewegt haben (auch schnelles
   * Fallen rutscht nicht durch die Platte). Gemessen an der Lage vor dem Schritt. Sonst null.
   */
  moverSupport(x: number, yStart: number, yEnd: number, z: number): MoverInstance | null {
    for (const m of this.movers) {
      const top = m.prev.y + m.half.y;
      if (yStart < top - 0.35 || yEnd > top + 0.45) continue;
      const dx = x - m.prev.x;
      const dz = z - m.prev.z;
      const lx = m.cos * dx - m.sin * dz;
      const lz = m.sin * dx + m.cos * dz;
      if (Math.abs(lx) <= m.half.x + 0.2 && Math.abs(lz) <= m.half.z + 0.2) return m;
    }
    return null;
  }

  /** Sprungpilz unter diesem Punkt (Füsse bzw. Ballunterkante), sonst null. */
  padUnder(x: number, y: number, z: number): PadInstance | null {
    for (const pad of this.pads) {
      const dy = y - pad.top;
      if (dy < -0.3 || dy > 0.45) continue;
      if ((x - pad.x) ** 2 + (z - pad.z) ** 2 <= pad.r * pad.r) return pad;
    }
    return null;
  }

  /** Höhe der Objektmitte: aus der Datei oder auf dem Terrain stehend (leicht eingesunken). */
  propCenterY(prop: HoleDef['props'][number]): number {
    if (prop.y !== undefined) return prop.y;
    // Sprungpilz: Auslösefläche 10 cm über dem Boden.
    if (prop.type === 'pad') return this.terrain.heightAt(prop.x, prop.z) + 0.1 - prop.size[1] / 2;
    const height = prop.size[1];
    return this.terrain.heightAt(prop.x, prop.z) + height / 2 - 0.3;
  }

  addPlayer(id: PlayerId, slot: number): PlayerSim {
    const spawn = this.spawnPoint(-1, slot);
    const player = new PlayerSim(this, id, slot, spawn);
    const spot = this.ballSpot(spawn);
    player.ball = new BallSim(this, id, spot.x, spot.y, spot.z);
    this.players.push(player);
    this.balls.push(player.ball);
    return player;
  }

  /** Spieler samt Ball aus der Welt nehmen (Handy abgemeldet oder Reconnect-Fenster abgelaufen). */
  removePlayer(id: PlayerId): boolean {
    const index = this.players.findIndex((p) => p.id === id);
    if (index < 0) return false;
    if (this.players[index].riding) this.carts.eject(this.players[index], false);
    this.carts.forget(id);
    const [player] = this.players.splice(index, 1);
    const ballIndex = this.balls.indexOf(player.ball);
    if (ballIndex >= 0) this.balls.splice(ballIndex, 1);
    player.ball.dispose();
    player.dispose();
    return true;
  }

  getPlayer(id: PlayerId): PlayerSim | undefined {
    return this.players.find((p) => p.id === id);
  }

  /** Ein fester Simulationsschritt. */
  step(dt: number, intents: ReadonlyMap<PlayerId, PlayerIntent>): void {
    this.time += dt;
    this.moveMovers(dt);
    this.carts.step(dt, intents);
    for (const player of this.players) player.step(dt, intents.get(player.id) ?? this.idle);
    this.gates.stepPlayers();
    for (const ball of this.balls) ball.preStep(dt);
    this.world.timestep = dt;
    this.world.step();
    for (const ball of this.balls) ball.postStep(dt);
    this.gates.stepBalls(dt);
    this.checkBallHits();
    this.items.step(dt);
  }

  // ───────────────────────── Kontext-Aktion ─────────────────────────

  /** Was die Kontext-Taste (E / Handy-Knopf) gerade bewirken würde – oder null. */
  interactKind(player: PlayerSim): InteractKind | null {
    if (player.riding) return 'cartExit';
    if (player.mode !== 'normal') return null;
    if (this.carts.enterable(player)) return 'cartEnter';
    return null;
  }

  /** Kontext-Taste: aus dem Cart aussteigen oder in ein Cart steigen. */
  interact(player: PlayerSim): void {
    switch (this.interactKind(player)) {
      case 'cartExit':
        this.carts.eject(player);
        break;
      case 'cartEnter': {
        const cart = this.carts.enterable(player);
        if (cart) this.carts.enter(player, cart);
        break;
      }
      default:
        break;
    }
  }

  // ───────────────────────── Kampf ─────────────────────────

  /** Treffer auf einen Spieler auswerten und melden. Alle Trefferquellen laufen hier durch. */
  hitPlayer(target: PlayerSim, spec: HitSpec): HitResult {
    if (this.allies(spec.by, target.id)) return 'immune';
    const result = target.hit(spec.ko, spec.dirX, spec.dirZ, spec.kind);
    this.emit({
      type: 'hit',
      playerId: target.id,
      by: spec.by,
      cause: spec.cause,
      result,
      ko: result === 'knocked' ? spec.ko : 0,
      pos: { ...target.pos },
    });
    return result;
  }

  /** Gleiches Team und Eigenbeschuss aus? Dann trifft nichts von `by` den Spieler `id`. */
  allies(by: PlayerId | null | undefined, id: PlayerId): boolean {
    if (this.friendlyFire || !by || by === id) return false;
    const team = this.teamOf.get(by);
    return team !== undefined && team === this.teamOf.get(id);
  }

  /** Schlägerschwung: trifft alle Gegner in Reichweite vor dem Golfer (leichter Knockout). Ein Treffer gibt dem Angreifer kurz Tempo. */
  melee(attacker: PlayerSim): void {
    if (!this.meleeEnabled) return;
    const m = this.bal.melee;
    attacker.swing();
    const half = (m.arcDeg * DEG2RAD) / 2;
    // Feuerschläger: reicht weiter und schleudert die Getroffenen viel weiter weg.
    const fire = attacker.fireClubLeft > 0;
    const fireParams = fire ? ITEMS_BY_ID.get('duesendriver')?.params : undefined;
    const range = m.range * (fireParams?.meleeRange ?? 1);
    const ko = fireParams?.meleeKo ?? m.ko;
    let hits = 0;
    let first: PlayerSim | null = null;
    for (const target of this.players) {
      if (target === attacker || !target.targetable || this.allies(attacker.id, target.id)) continue;
      const dx = target.pos.x - attacker.pos.x;
      const dz = target.pos.z - attacker.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range || Math.abs(target.pos.y - attacker.pos.y) > 1.6) continue;
      // Vor dem Golfer: gemessen an Blick- und Zielrichtung (wer läuft, schaut in Laufrichtung).
      const bearing = Math.atan2(dx, dz);
      if (dist > 0.3 && Math.abs(angleOf(attacker.yaw, bearing)) > half && Math.abs(angleOf(attacker.aimYaw, bearing)) > half) continue;
      first ??= target;
      const result = this.hitPlayer(target, { by: attacker.id, cause: fire ? 'duesendriver' : 'melee', kind: 'melee', ko: koLevel(ko), dirX: dx, dirZ: dz });
      if (result === 'knocked') hits++;
    }
    if (first) attacker.yaw = Math.atan2(first.pos.x - attacker.pos.x, first.pos.z - attacker.pos.z);
    if (hits > 0) attacker.meleeBoostLeft = m.speedBoostDuration;
    this.emit({ type: 'melee', playerId: attacker.id, hits, ...(fire ? { fire: true } : {}) });
  }

  /**
   * Schnelle Bälle hauen fremde Spieler um (leichter Knockout). Bälle und Spieler stossen sich in der Physik nicht,
   * deshalb wird hier die Strecke des Balls in diesem Schritt gegen jeden Spieler geprüft.
   */
  private checkBallHits(): void {
    const b = this.bal.ball;
    const reach = this.bal.player.radius + b.radius;
    const height = this.bal.player.height;
    for (const ball of this.balls) {
      if (ball.phase !== 'moving' || ball.speed < b.stunSpeed) continue;
      const ax = ball.prevPos.x;
      const az = ball.prevPos.z;
      const dx = ball.pos.x - ax;
      const dz = ball.pos.z - az;
      const lengthSq = dx * dx + dz * dz;
      for (const player of this.players) {
        if (player.id === ball.ownerId || !player.targetable) continue;
        // Nächster Punkt der Strecke zum Spieler (waagrecht), Höhe dort interpoliert.
        const t = lengthSq > 1e-9 ? Math.max(0, Math.min(1, ((player.pos.x - ax) * dx + (player.pos.z - az) * dz) / lengthSq)) : 1;
        const px = ax + dx * t;
        const pz = az + dz * t;
        const py = ball.prevPos.y + (ball.pos.y - ball.prevPos.y) * t;
        if (Math.hypot(player.pos.x - px, player.pos.z - pz) > reach) continue;
        if (py < player.pos.y - b.radius || py > player.pos.y + height + b.radius) continue;
        const result = this.hitPlayer(player, {
          by: ball.lastHitBy ?? ball.ownerId,
          cause: 'ball',
          kind: 'ball',
          ko: koLevel(b.ko),
          dirX: dx,
          dirZ: dz,
        });
        if (result === 'dodged') continue;
        // Der Ball prallt ab und verliert den Grossteil seines Tempos.
        const nx = px - player.pos.x;
        const nz = pz - player.pos.z;
        const n = Math.hypot(nx, nz);
        if (n > 1e-6) ball.deflect(nx / n, nz / n, 0.4);
        else ball.deflect(-dx / Math.sqrt(lengthSq || 1), -dz / Math.sqrt(lengthSq || 1), 0.4);
        break;
      }
    }
  }

  /** Strahl gegen feste Hindernisse (Terrain, Objekte, Bäume). Liefert die Distanz bis zum Treffer oder null. */
  rayStatic(from: Vec3, dir: Vec3, maxDist: number): number | null {
    const ray = this.rayDir;
    ray.origin.x = from.x;
    ray.origin.y = from.y;
    ray.origin.z = from.z;
    ray.dir.x = dir.x;
    ray.dir.y = dir.y;
    ray.dir.z = dir.z;
    const hit = this.world.castRay(ray, maxDist, true, undefined, GROUND_QUERY);
    return hit ? hit.timeOfImpact : null;
  }

  emit(event: SimEvent): void {
    this.events.push(event);
  }

  drainEvents(): SimEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  /** Strahl senkrecht nach unten gegen festen Boden (Terrain, Brücken, Felsen). */
  probeGround(x: number, y: number, z: number, maxDist: number, solidOnly = false): GroundHit | null {
    const ray = this.ray;
    ray.origin.x = x;
    ray.origin.y = y;
    ray.origin.z = z;
    const hit = this.world.castRayAndGetNormal(
      ray,
      maxDist,
      true,
      undefined,
      GROUND_QUERY,
      undefined,
      undefined,
      solidOnly && this.floatingColliders.size > 0 ? (c) => !this.floatingColliders.has(c.handle) : undefined,
    );
    if (!hit) return null;
    const handle = hit.collider.handle;
    const surface =
      handle === this.terrainHandle ? this.terrain.surfaceAt(x, z) : (this.surfaceByCollider.get(handle) ?? 'rock');
    return { dist: hit.timeOfImpact, normal: hit.normal, surface };
  }

  /**
   * Höhe des obersten festen Bodens an (x, z) – berücksichtigt auch Brücken. `solidOnly`: schwebende Inseln
   * und bewegliche Plattformen zählen nicht (für Bots und Rettungs-Checks).
   */
  groundY(x: number, z: number, solidOnly = false): number {
    const top = this.terrain.maxHeight + 30;
    const hit = this.probeGround(x, top, z, top - this.hole.killY, solidOnly);
    return hit ? top - hit.dist : this.terrain.heightAt(x, z);
  }

  /** Kann ein Spieler von Höhe `fromY` gefahrlos nach (x, z) treten? (kein Wasser, keine Kante, im Feld) */
  isSafeGround(x: number, z: number, fromY: number): boolean {
    if (!this.terrain.inBounds(x, z, 1)) return false;
    const y = this.groundY(x, z, true);
    if (Math.abs(y - fromY) > 0.8) return false;
    return this.hole.waterLevel === null || y > this.hole.waterLevel + 0.05;
  }

  /** Startpunkt am Abschlag (checkpoint = -1) oder an einem Checkpoint, mit Blick zum Loch. */
  spawnPoint(checkpoint: number, slot: number): Vec3 & { yaw: number } {
    if (checkpoint < 0) {
      const tee = teePosition(this.hole, this.terrain, slot, this.slotCount);
      return { ...tee, y: this.groundY(tee.x, tee.z) };
    }
    const cp = this.checkpoints[checkpoint];
    const yaw = Math.atan2(this.holePos.x - cp.x, this.holePos.z - cp.z);
    // Mehrere Spieler stehen quer zur Blickrichtung nebeneinander.
    const offset = (slot - (this.slotCount - 1) / 2) * 1.1;
    const x = cp.x - Math.cos(yaw) * offset;
    const z = cp.z + Math.sin(yaw) * offset;
    return { x, y: this.groundY(x, z), z, yaw };
  }

  /** Ballposition vor einem Startpunkt. */
  ballSpot(spawn: Vec3 & { yaw: number }): Vec3 {
    const x = spawn.x + Math.sin(spawn.yaw) * BALL_AHEAD;
    const z = spawn.z + Math.cos(spawn.yaw) * BALL_AHEAD;
    return { x, y: this.groundY(x, z) + this.bal.ball.radius, z };
  }

  checkCheckpoints(player: PlayerSim): void {
    const r = this.bal.checkpoint.radius;
    for (let i = 0; i < this.checkpoints.length; i++) {
      if (i === player.checkpoint) continue;
      const cp = this.checkpoints[i];
      if (Math.hypot(player.pos.x - cp.x, player.pos.z - cp.z) < r && Math.abs(player.pos.y - cp.y) < 4) {
        player.checkpoint = i;
        this.emit({ type: 'checkpoint', playerId: player.id, index: i });
      }
    }
  }

  /** Ball oder Spieler in Wasser/Abgrund/Aus: Reset am Checkpoint nach kurzer Verzögerung. */
  onHazard(playerId: PlayerId, reason: HazardReason, who: 'ball' | 'player'): void {
    const player = this.getPlayer(playerId);
    if (!player || player.mode === 'finished') return;
    const r = this.bal.respawn;
    const ball = player.ball;

    if (player.mode === 'respawning') {
      // Spieler wartet bereits; fällt jetzt noch der Ball hinein, kommt er einfach mit.
      if (who === 'ball') ball.beginRespawn();
      return;
    }
    this.emit({ type: 'hazard', playerId, reason, who, pos: who === 'ball' ? { ...ball.pos } : { ...player.pos } });
    if (who === 'ball') player.strokes += r.penaltyStrokes;
    // Wer ausgeknockt ins Wasser oder in den Abgrund fliegt, findet seinen Ball dort, wo er lag.
    const knocked = who === 'player' && player.mode === 'stunned';
    if (who === 'ball' || (r.ballResetsWithPlayer && !knocked)) ball.beginRespawn();
    player.beginRespawn(r.delay);
  }

  finishRespawn(player: PlayerSim): void {
    const spawn = this.spawnPoint(player.checkpoint, player.slot);
    player.teleport(spawn.x, spawn.y, spawn.z, spawn.yaw);
    if (player.ball.phase === 'respawning') {
      const spot = this.ballSpot(spawn);
      player.ball.place(spot.x, spot.y, spot.z);
    }
    this.emit({ type: 'respawn', playerId: player.id, pos: { ...player.pos } });
  }

  onBallHoled(ball: BallSim): void {
    const player = this.getPlayer(ball.ownerId);
    if (!player) return;
    player.finish(this.time);
    this.emit({ type: 'holeIn', playerId: player.id, strokes: player.strokes, time: this.time, pos: { ...this.holePos } });
  }

  dispose(): void {
    this.world.free();
  }
}
