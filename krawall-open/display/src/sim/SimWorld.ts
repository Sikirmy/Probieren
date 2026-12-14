// Die Simulation eines Lochs: Physikwelt, Terrain, Objekte, Spieler und Bälle.
// Host-autoritativ und ohne Grafik – läuft im Browser genauso wie im Node-Test.

import { DEG2RAD, angleDiff as angleOf, buildTerrain, generateScatter, mulberry32, teePosition } from '@krawall/shared';
import type { Balancing, HoleDef, InteractKind, PlayerId, ScatterInstance, SurfaceType, Terrain, Vec3, WindState } from '@krawall/shared';
import { BallSim } from './BallSim';
import { CartSystem } from './CartSystem';
import { ItemSystem } from './ItemSystem';
import { GROUND_QUERY, RAPIER, STATIC_GROUPS } from './physics';
import { PlayerSim } from './PlayerSim';
import { idleIntent } from './types';
import type { GroundHit, HazardReason, HitCause, HitKind, HitResult, PlayerIntent, SimEvent } from './types';

/** Ein Treffer auf einen Spieler: wer, womit, wie stark, in welche Richtung. */
export interface HitSpec {
  by: PlayerId | null;
  cause: HitCause;
  kind: HitKind;
  stun: number;
  knockback: number;
  dirX: number;
  dirZ: number;
}

/** Abstand Spieler -> Ball beim Abschlag und nach einem Reset. */
const BALL_AHEAD = 1.3;
/** Dicke der Eisplatte auf gefrorenem Wasser (m). */
const ICE_THICKNESS = 0.3;

/** Gefrorene Wasserfläche (Frostbeule): begehbar, bis sie taut. */
export interface IceZone {
  id: number;
  x: number;
  z: number;
  radius: number;
  left: number;
  handle: number;
}

export class SimWorld {
  readonly world: RAPIER.World;
  readonly characterController: RAPIER.KinematicCharacterController;
  readonly terrain: Terrain;
  readonly scatter: ScatterInstance[];
  /** Mittelpunkt des Lochs auf Höhe des Grüns. */
  readonly holePos: Vec3;
  readonly checkpoints: Vec3[];
  readonly players: PlayerSim[] = [];
  readonly balls: BallSim[] = [];
  /** Ereignisse seit dem letzten Leeren; der Aufrufer holt sie mit drainEvents(). */
  private events: SimEvent[] = [];
  readonly rng: () => number;
  /** Sekunden seit Lochstart. */
  time = 0;
  /** Erwartete Spielerzahl (für die Verteilung der Startplätze). */
  slotCount = 1;
  /** Koffer, Inventar und Item-Wirkungen. */
  readonly items: ItemSystem;
  /** Golfcarts (Item Caddy-Karre). */
  readonly carts: CartSystem;
  /** Wind dieses Lochs: schiebt Bälle in der Luft. */
  wind: WindState = { dir: 0, strength: 0 };
  /** Eisplatten auf dem Wasser. */
  readonly ice: IceZone[] = [];
  private nextIceId = 1;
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

    for (const prop of hole.props) {
      const y = this.propCenterY(prop);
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
      this.surfaceByCollider.set(this.world.createCollider(desc).handle, prop.surface);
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
  }

  /** Höhe der Objektmitte: aus der Datei oder auf dem Terrain stehend (leicht eingesunken). */
  propCenterY(prop: HoleDef['props'][number]): number {
    if (prop.y !== undefined) return prop.y;
    const height = prop.type === 'box' ? prop.size[1] : prop.size[1];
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
    this.carts.step(dt, intents);
    for (const player of this.players) player.step(dt, intents.get(player.id) ?? this.idle);
    for (const ball of this.balls) ball.preStep(dt);
    this.world.timestep = dt;
    this.world.step();
    for (const ball of this.balls) ball.postStep(dt);
    this.checkBallHits();
    this.items.step(dt);
    this.stepIce(dt);
  }

  // ───────────────────────── Kontext-Aktion ─────────────────────────

  /** Was die Kontext-Taste (E / Handy-Knopf) gerade bewirken würde – oder null. */
  interactKind(player: PlayerSim): InteractKind | null {
    if (player.riding) return 'cartExit';
    if (player.mode !== 'normal') return null;
    if (player.sneaking && this.items.defusableMine(player)) return 'defuse';
    if (this.carts.enterable(player)) return 'cartEnter';
    return null;
  }

  /** Kontext-Taste: aussteigen, Mine entschärfen oder in ein Cart steigen. */
  interact(player: PlayerSim): void {
    switch (this.interactKind(player)) {
      case 'cartExit':
        this.carts.eject(player);
        break;
      case 'defuse': {
        const mine = this.items.defusableMine(player);
        if (mine) this.items.defuse(mine, player);
        break;
      }
      case 'cartEnter': {
        const cart = this.carts.enterable(player);
        if (cart) this.carts.enter(player, cart);
        break;
      }
      default:
        break;
    }
  }

  // ───────────────────────── Eis ─────────────────────────

  /** Wasser im Umkreis gefrieren lassen. Liefert true, wenn dort überhaupt Wasser war. */
  freezeWater(x: number, z: number, radius: number, seconds: number): boolean {
    const level = this.hole.waterLevel;
    if (level === null) return false;
    // Nur wenn im Umkreis wirklich Wasser ist (Terrain unter dem Spiegel).
    let wet = false;
    for (let i = 0; i < 9 && !wet; i++) {
      const a = (i / 8) * Math.PI * 2;
      const r = i === 8 ? 0 : radius * 0.7;
      if (this.terrain.heightAt(x + Math.sin(a) * r, z + Math.cos(a) * r) < level - 0.05) wet = true;
    }
    if (!wet) return false;
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.cylinder(ICE_THICKNESS / 2, radius)
        .setTranslation(x, level - ICE_THICKNESS / 2 + 0.08, z)
        .setRestitution(0)
        .setCollisionGroups(STATIC_GROUPS),
    );
    this.surfaceByCollider.set(collider.handle, 'ice');
    this.ice.push({ id: this.nextIceId++, x, z, radius, left: seconds, handle: collider.handle });
    return true;
  }

  isWaterFrozenAt(x: number, z: number): boolean {
    return this.ice.some((zone) => Math.hypot(x - zone.x, z - zone.z) <= zone.radius);
  }

  private stepIce(dt: number): void {
    for (let i = this.ice.length - 1; i >= 0; i--) {
      const zone = this.ice[i];
      zone.left -= dt;
      if (zone.left > 0) continue;
      const collider = this.world.getCollider(zone.handle);
      if (collider) this.world.removeCollider(collider, false);
      this.surfaceByCollider.delete(zone.handle);
      this.ice.splice(i, 1);
    }
  }

  // ───────────────────────── Kampf ─────────────────────────

  /** Treffer auf einen Spieler auswerten und melden. Alle Trefferquellen laufen hier durch. */
  hitPlayer(target: PlayerSim, spec: HitSpec): HitResult {
    if (this.allies(spec.by, target.id)) return 'immune';
    const result = target.hit(spec.stun, spec.dirX, spec.dirZ, spec.knockback, spec.kind);
    this.emit({
      type: 'hit',
      playerId: target.id,
      by: spec.by,
      cause: spec.cause,
      result,
      stun: result === 'stunned' ? target.stunLeft : 0,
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

  /** Schlägerschwung: trifft alle Gegner in Reichweite vor dem Golfer. Ein Treffer gibt dem Angreifer kurz Tempo. */
  melee(attacker: PlayerSim): void {
    if (!this.meleeEnabled) return;
    const m = this.bal.melee;
    attacker.swing();
    const half = (m.arcDeg * DEG2RAD) / 2;
    let hits = 0;
    let first: PlayerSim | null = null;
    for (const target of this.players) {
      if (target === attacker || !target.targetable || this.allies(attacker.id, target.id)) continue;
      const dx = target.pos.x - attacker.pos.x;
      const dz = target.pos.z - attacker.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > m.range || Math.abs(target.pos.y - attacker.pos.y) > 1.6) continue;
      // Vor dem Golfer: gemessen an Blick- und Zielrichtung (wer läuft, schaut in Laufrichtung).
      const bearing = Math.atan2(dx, dz);
      if (dist > 0.3 && Math.abs(angleOf(attacker.yaw, bearing)) > half && Math.abs(angleOf(attacker.aimYaw, bearing)) > half) continue;
      first ??= target;
      const result = this.hitPlayer(target, { by: attacker.id, cause: 'melee', kind: 'melee', stun: m.stun, knockback: m.knockback, dirX: dx, dirZ: dz });
      if (result === 'stunned') hits++;
    }
    if (first) attacker.yaw = Math.atan2(first.pos.x - attacker.pos.x, first.pos.z - attacker.pos.z);
    if (hits > 0) attacker.meleeBoostLeft = m.speedBoostDuration;
    this.emit({ type: 'melee', playerId: attacker.id, hits });
  }

  /**
   * Schnelle Bälle stunnen fremde Spieler. Bälle und Spieler stossen sich in der Physik nicht,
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
          stun: b.stunDuration,
          knockback: b.stunKnockback,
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
  probeGround(x: number, y: number, z: number, maxDist: number): GroundHit | null {
    const ray = this.ray;
    ray.origin.x = x;
    ray.origin.y = y;
    ray.origin.z = z;
    const hit = this.world.castRayAndGetNormal(ray, maxDist, true, undefined, GROUND_QUERY);
    if (!hit) return null;
    const handle = hit.collider.handle;
    const surface =
      handle === this.terrainHandle ? this.terrain.surfaceAt(x, z) : (this.surfaceByCollider.get(handle) ?? 'rock');
    return { dist: hit.timeOfImpact, normal: hit.normal, surface };
  }

  /** Höhe des obersten festen Bodens an (x, z) – berücksichtigt auch Brücken. */
  groundY(x: number, z: number): number {
    const top = this.terrain.maxHeight + 30;
    const hit = this.probeGround(x, top, z, top - this.hole.killY);
    return hit ? top - hit.dist : this.terrain.heightAt(x, z);
  }

  /** Kann ein Spieler von Höhe `fromY` gefahrlos nach (x, z) treten? (kein Wasser, keine Kante, im Feld) */
  isSafeGround(x: number, z: number, fromY: number): boolean {
    if (!this.terrain.inBounds(x, z, 1)) return false;
    const y = this.groundY(x, z);
    if (Math.abs(y - fromY) > 0.8) return false;
    return this.hole.waterLevel === null || y > this.hole.waterLevel + 0.05 || this.isWaterFrozenAt(x, z);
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
    if (who === 'ball' || r.ballResetsWithPlayer) ball.beginRespawn();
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
