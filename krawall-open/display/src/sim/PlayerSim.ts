// Golfer: kinematischer Charakter-Controller (Laufen, Springen, Hechtsprung, Schleichen)
// und die Schlagmechanik (Aufladen, Overcharge, Abschlag).

import { DEG2RAD, angleDiff, clamp, wrapAngle } from '@krawall/shared';
import type { PlayerId, PlayerMode, SurfaceType, Vec3 } from '@krawall/shared';
import type { BallSim } from './BallSim';
import { PLAYER_GROUPS, RAPIER } from './physics';
import { shotVelocity } from './shot';
import type { SimWorld } from './SimWorld';
import type { HitKind, HitResult, PlayerIntent } from './types';

/** Ein Item im Inventar: Id aus items.json und verbleibende Ladungen. */
export interface ItemSlot {
  id: string;
  charges: number;
}

/** Treffer dieser Art wehren die i-Frames des Hechtsprungs ab (Projektile, Schüsse, fliegende Bälle). */
const DODGEABLE: ReadonlySet<HitKind> = new Set<HitKind>(['projectile', 'hitscan', 'ball', 'cart']);

/** Abstand, den der Charakter-Controller zu Hindernissen hält. */
const SKIN = 0.03;

export class PlayerSim {
  /** Position der Füsse. */
  readonly pos: Vec3;
  readonly prevPos: Vec3;
  readonly vel: Vec3 = { x: 0, y: 0, z: 0 };
  /** Blickrichtung des Körpers (rad, 0 = +Z). */
  yaw: number;
  prevYaw: number;
  /** Kamera-/Zielrichtung. */
  aimYaw: number;
  prevAimYaw: number;
  mode: PlayerMode = 'normal';
  grounded = true;
  sneaking = false;
  surface: SurfaceType | null = null;

  inShotRange = false;
  /** Steht seitlich am Ball, bereit zum Schlag. */
  stance = false;
  /** null = lädt nicht, sonst 0..overchargeMax. */
  charge: number | null = null;
  angleIndex: number;
  strokes = 0;
  /** Sekunden seit dem letzten Schlag (für die Schwung-Animation). */
  sinceShot = Infinity;

  /** Zuletzt aktivierter Checkpoint, -1 = Abschlag. */
  checkpoint = -1;
  respawnLeft = 0;
  stunLeft = 0;
  iframesLeft = 0;
  diveCooldown = 0;
  holedAt: number | null = null;

  // ── Kampf ──
  /** Sekunden seit dem letzten Schlägerschwung (für die Animation). */
  sinceMelee = Infinity;
  meleeCooldown = 0;
  /** Tempo-Schub nach einem Nahkampf-Treffer. */
  meleeBoostLeft = 0;
  /** Käseglocke: blockt alle Treffer. */
  shieldLeft = 0;
  /** Schutz nach dem dritten Treffer in kurzer Folge. */
  invulnerableLeft = 0;
  /** Doppelter Espresso: schneller, bis zum nächsten Treffer. */
  espressoLeft = 0;
  espressoBonus = 0;
  /** Treffer in Folge (siehe balancing.protection). */
  hitCount = 0;
  lastHitAt = -Infinity;
  /** Ein Suchdackel hat diesen Spieler erfasst (setzt das Item-System jeden Schritt). */
  locked = false;
  /** Riesensprung (Flummi-Treter): bis zur Landung bleibt das Tempo erhalten. */
  launched = false;
  /** Frostbeule: eingefroren (mode 'frozen'). */
  frozenLeft = 0;
  /** XXL-Brezel: riesig, schubst alle weg. */
  giantLeft = 0;
  giantBonus = 0;
  giantScale = 1;
  /** Zielgrösse, solange die XXL-Brezel wirkt. */
  giantSize = 2.5;
  /** Nebelkerze: in den Kacheln der anderen unsichtbar, für Items nicht anvisierbar. */
  invisibleLeft = 0;
  /** Paparazzo: Kachel und Handy sind weiss. */
  blindLeft = 0;
  /** Düsen-Driver: der nächste Schlag fliegt mit mehr Kraft und streut. */
  superShot: { powerMul: number; spreadDeg: number } | null = null;
  /** Golfcart, in dem der Spieler sitzt (mode 'driving' oder 'passenger'). */
  cartId: number | null = null;
  /** Sekunden seit dem letzten Item-Einsatz und welches es war (für die Animation). */
  sinceItem = Infinity;
  lastItem = '';

  // ── Items ──
  readonly items: (ItemSlot | null)[];
  /** Index des gewählten Item-Slots. */
  selected = 0;
  /** Item-Taste/-Karte gehalten: Display zeigt, wen das gewählte Item treffen würde. */
  aimingItem = false;

  ball!: BallSim;

  private readonly body: RAPIER.RigidBody;
  private readonly collider: RAPIER.Collider;
  private readonly halfHeight: number;
  private chargeTime = 0;
  private shotCooldown = 0;
  private prevShotHeld = false;
  private coyote = 0;
  private jumpBuffer = 0;
  private diveLeft = 0;
  private diveX = 0;
  private diveZ = 0;

  constructor(
    private readonly sim: SimWorld,
    readonly id: PlayerId,
    /** Startplatz-Index (bestimmt den Versatz an Abschlag und Checkpoints). */
    readonly slot: number,
    spawn: Vec3 & { yaw: number },
  ) {
    const p = sim.bal.player;
    this.halfHeight = p.height / 2;
    this.pos = { x: spawn.x, y: spawn.y, z: spawn.z };
    this.prevPos = { ...this.pos };
    this.yaw = this.prevYaw = this.aimYaw = this.prevAimYaw = spawn.yaw;
    this.angleIndex = sim.bal.shot.defaultAngle;
    this.items = new Array<ItemSlot | null>(sim.bal.items.slots).fill(null);
    this.body = sim.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spawn.x, spawn.y + this.halfHeight + SKIN, spawn.z),
    );
    this.collider = sim.world.createCollider(
      RAPIER.ColliderDesc.capsule(this.halfHeight - p.radius, p.radius).setCollisionGroups(PLAYER_GROUPS),
      this.body,
    );
  }

  /** Darf der Spieler gerade handeln (laufen, schlagen)? */
  get active(): boolean {
    return this.mode === 'normal' || this.mode === 'dive';
  }

  step(dt: number, intent: PlayerIntent): void {
    const sim = this.sim;
    const bal = sim.bal;
    const p = bal.player;
    const pos = this.pos;
    this.prevPos.x = pos.x;
    this.prevPos.y = pos.y;
    this.prevPos.z = pos.z;
    this.prevYaw = this.yaw;
    this.prevAimYaw = this.aimYaw;

    this.sinceShot += dt;
    if (this.diveCooldown > 0) this.diveCooldown -= dt;
    if (this.shotCooldown > 0) this.shotCooldown -= dt;
    if (this.iframesLeft > 0) this.iframesLeft -= dt;
    this.sinceMelee += dt;
    if (this.meleeCooldown > 0) this.meleeCooldown -= dt;
    if (this.meleeBoostLeft > 0) this.meleeBoostLeft -= dt;
    if (this.shieldLeft > 0) this.shieldLeft -= dt;
    if (this.invulnerableLeft > 0) this.invulnerableLeft -= dt;
    if (this.espressoLeft > 0) this.espressoLeft -= dt;
    this.sinceItem += dt;
    if (this.giantLeft > 0) this.giantLeft -= dt;
    if (this.blindLeft > 0) this.blindLeft -= dt;
    if (this.invisibleLeft > 0) {
      this.invisibleLeft -= dt;
      if (this.invisibleLeft <= 0) this.reveal();
    }
    // Riesenwuchs wächst und schrumpft in einer halben Sekunde.
    const giantTarget = this.giantLeft > 0 ? this.giantSize : 1;
    this.giantScale += clamp(giantTarget - this.giantScale, -dt * 3, dt * 3);

    if (this.mode === 'respawning') {
      this.respawnLeft -= dt;
      if (this.respawnLeft <= 0) sim.finishRespawn(this);
      this.prevShotHeld = intent.shotHeld;
      return;
    }
    if (this.mode === 'stunned') {
      this.stunLeft -= dt;
      if (this.stunLeft <= 0) {
        this.stunLeft = 0;
        this.mode = 'normal';
      }
    }
    if (this.mode === 'frozen') {
      this.frozenLeft -= dt;
      this.vel.x = this.vel.z = 0;
      if (this.frozenLeft <= 0) {
        this.frozenLeft = 0;
        this.mode = 'normal';
      }
    }
    if (this.mode === 'driving' || this.mode === 'passenger') {
      // Im Cart: Das Cart bewegt den Spieler. Zielen, Items und Aussteigen gehen.
      this.aimYaw = wrapAngle(this.aimYaw + intent.aimDelta);
      this.sneaking = false;
      this.inShotRange = false;
      this.cancelCharge();
      this.prevShotHeld = intent.shotHeld;
      this.aimingItem = false;
      if (intent.interact) sim.interact(this);
      else if (this.mode === 'driving' || this.mode === 'passenger') this.handleItems(intent);
      return;
    }

    this.aimYaw = wrapAngle(this.aimYaw + intent.aimDelta);
    this.angleIndex = clamp(Math.round(intent.angleIndex), 0, bal.shot.angles.length - 1);
    const controllable = this.mode === 'normal';
    this.sneaking = controllable && intent.sneak;

    this.updateShot(dt, intent, controllable);

    // ── Items, Nahkampf, Kontext-Aktion ──
    this.aimingItem = false;
    if (controllable) {
      this.handleItems(intent);
      if (intent.melee && this.meleeCooldown <= 0 && this.mode === 'normal') sim.melee(this);
      if (intent.interact && this.mode === 'normal') sim.interact(this);
      // Ins Cart gestiegen: Den Rest dieses Schritts übernimmt das Cart.
      if (this.cartId !== null) {
        this.prevShotHeld = intent.shotHeld;
        return;
      }
    }

    // ── Bewegungswunsch in Weltkoordinaten (Kamera-relativ) ──
    let wishX = 0;
    let wishZ = 0;
    if (controllable && this.charge === null) {
      const sin = Math.sin(this.aimYaw);
      const cos = Math.cos(this.aimYaw);
      wishX = -cos * intent.moveX + sin * intent.moveY;
      wishZ = sin * intent.moveX + cos * intent.moveY;
      const len = Math.hypot(wishX, wishZ);
      if (len > 1) {
        wishX /= len;
        wishZ /= len;
      }
    }
    const wishLen = Math.hypot(wishX, wishZ);

    // ── Hechtsprung ──
    if (intent.dive && controllable && this.diveCooldown <= 0) {
      if (this.charge !== null) this.cancelCharge();
      const d = p.dive;
      // In Stick-Richtung; ohne Eingabe nach vorn aus Sicht der Kamera.
      const dirX = wishLen > 0.2 ? wishX / wishLen : Math.sin(this.aimYaw);
      const dirZ = wishLen > 0.2 ? wishZ / wishLen : Math.cos(this.aimYaw);
      this.mode = 'dive';
      this.diveLeft = d.duration;
      this.iframesLeft = d.iframes;
      this.diveCooldown = d.cooldown;
      this.diveX = dirX * (d.distance / d.duration);
      this.diveZ = dirZ * (d.distance / d.duration);
      this.vel.y = d.hop;
      this.yaw = Math.atan2(dirX, dirZ);
      this.grounded = false;
      sim.emit({ type: 'dive', playerId: this.id });
    }

    // ── Schlaghaltung: Wer ohne Eingabe am Ball steht (oder auflädt), tritt seitlich neben den Ball ──
    // (Nur an einem ruhenden Ball – einem rollenden Ball läuft der Golfer nicht von selbst hinterher.)
    const stance =
      this.inShotRange &&
      this.grounded &&
      this.mode === 'normal' &&
      (this.charge !== null || (wishLen < 0.1 && this.ball.phase === 'resting'))
        ? this.stanceTarget()
        : null;
    this.stance = stance !== null;

    const surf = bal.surfaces[this.surface ?? 'fairway'];
    if (stance) {
      const dx = stance.x - pos.x;
      const dz = stance.z - pos.z;
      const d = Math.hypot(dx, dz);
      // Höchstens Lauftempo, im letzten Schritt genau ankommen.
      const speed = d > 0.01 ? Math.min(p.runSpeed, d / dt) : 0;
      this.vel.x = d > 0.01 ? (dx / d) * speed : 0;
      this.vel.z = d > 0.01 ? (dz / d) * speed : 0;
    } else if (this.mode === 'dive') {
      this.vel.x = this.diveX;
      this.vel.z = this.diveZ;
      this.diveLeft -= dt;
      if (this.diveLeft <= 0) {
        this.mode = 'normal';
        this.vel.x *= p.dive.exitSpeedKeep;
        this.vel.z *= p.dive.exitSpeedKeep;
      }
    } else if (this.launched && !this.grounded) {
      // Riesensprung: Das Tempo bleibt, lenken geht nur ein wenig.
      this.vel.x += wishX * 4 * dt;
      this.vel.z += wishZ * 4 * dt;
    } else {
      // Auf Zielgeschwindigkeit beschleunigen; in der Luft nur mit airControl, auf Eis mit wenig Grip.
      // Im Stun klingt der Rückstoss langsam ab.
      const maxSpeed = (this.sneaking ? p.sneakSpeed : p.runSpeed) * surf.playerSpeedMul * this.speedMul;
      const accel = p.groundAccel * (this.mode === 'stunned' ? 0.15 : this.grounded ? surf.playerGrip : p.airControl);
      const dx = wishX * maxSpeed - this.vel.x;
      const dz = wishZ * maxSpeed - this.vel.z;
      const dv = Math.hypot(dx, dz);
      const maxDv = accel * dt;
      if (dv <= maxDv) {
        this.vel.x += dx;
        this.vel.z += dz;
      } else {
        this.vel.x += (dx / dv) * maxDv;
        this.vel.z += (dz / dv) * maxDv;
      }
    }

    // ── Springen (mit Coyote-Zeit und Eingabepuffer) ──
    this.coyote = this.grounded ? p.coyoteTime : this.coyote - dt;
    this.jumpBuffer = intent.jump && controllable ? p.jumpBuffer : this.jumpBuffer - dt;
    if (this.jumpBuffer > 0 && this.coyote > 0 && this.mode === 'normal') {
      if (this.charge !== null) this.cancelCharge();
      this.vel.y = p.jumpSpeed;
      this.grounded = false;
      this.coyote = 0;
      this.jumpBuffer = 0;
      sim.emit({ type: 'jump', playerId: this.id });
    }

    this.vel.y = Math.max(this.vel.y - p.gravity * dt, -45);

    // ── Kollision: Rapier-Charakter-Controller korrigiert die gewünschte Bewegung ──
    const kcc = sim.characterController;
    const jumping = this.vel.y > 0;
    if (jumping) kcc.disableSnapToGround();
    else kcc.enableSnapToGround(0.3);
    kcc.computeColliderMovement(
      this.collider,
      { x: this.vel.x * dt, y: this.vel.y * dt, z: this.vel.z * dt },
      undefined,
      PLAYER_GROUPS,
    );
    const move = kcc.computedMovement();
    pos.x += move.x;
    pos.y += move.y;
    pos.z += move.z;
    this.body.setNextKinematicTranslation({ x: pos.x, y: pos.y + this.halfHeight + SKIN, z: pos.z });

    this.grounded = kcc.computedGrounded() && !jumping;
    if (this.grounded) {
      this.vel.y = 0;
      this.launched = false;
    }
    else if (jumping && move.y < this.vel.y * dt * 0.5) this.vel.y = 0; // Kopf angestossen

    // ── Blickrichtung ──
    let targetYaw = this.yaw;
    if (stance) targetYaw = stance.yaw;
    else if (this.charge !== null) targetYaw = this.aimYaw;
    else if (this.mode === 'normal' && wishLen > 0.1) targetYaw = Math.atan2(wishX, wishZ);
    this.yaw = wrapAngle(this.yaw + clamp(angleDiff(this.yaw, targetYaw), -p.turnRate * dt, p.turnRate * dt));

    // ── Untergrund, Checkpoints, Gefahren ──
    const ground = sim.probeGround(pos.x, pos.y + 0.4, pos.z, 1.0);
    this.surface = ground ? ground.surface : null;
    sim.checkCheckpoints(this);
    this.checkHazards();
  }

  /** Slot wählen, wegwerfen, einsetzen, zielen. */
  private handleItems(intent: PlayerIntent): void {
    if (intent.itemSlot >= 0 && intent.itemSlot < this.items.length) this.selected = Math.floor(intent.itemSlot);
    if (intent.cycleItem) this.cycleItem();
    if (intent.dropItem) this.dropItem();
    if (intent.useItem) this.sim.items.use(this, intent.itemTarget);
    this.aimingItem = intent.aimItem && !intent.useItem && this.items[this.selected] !== null;
  }

  private updateShot(dt: number, intent: PlayerIntent, controllable: boolean): void {
    const s = this.sim.bal.shot;
    const ball = this.ball;
    const reachable =
      (ball.phase === 'resting' || ball.phase === 'moving') &&
      ball.speed <= s.maxBallSpeedToHit &&
      Math.hypot(ball.pos.x - this.pos.x, ball.pos.z - this.pos.z) <= s.range &&
      Math.abs(ball.pos.y - (this.pos.y + this.halfHeight)) < 2;
    this.inShotRange = controllable && reachable;

    const pressed = intent.shotHeld && !this.prevShotHeld;
    this.prevShotHeld = intent.shotHeld;

    if (this.charge !== null) {
      if (!this.inShotRange) {
        this.cancelCharge(); // gestunnt, Ball weggestossen, ...
      } else if (!intent.shotHeld) {
        this.releaseShot();
      } else {
        this.chargeTime += dt;
        this.charge =
          this.chargeTime <= s.chargeTime
            ? this.chargeTime / s.chargeTime
            : Math.min(s.overchargeMax, 1 + ((this.chargeTime - s.chargeTime) / s.overchargeTime) * (s.overchargeMax - 1));
      }
    } else if (pressed && this.inShotRange && this.grounded && this.shotCooldown <= 0) {
      this.charge = 0;
      this.chargeTime = 0;
      this.vel.x = 0;
      this.vel.z = 0;
    }
  }

  /**
   * Standpunkt neben dem Ball: Ziellinie links vom Golfer (Rechtshänder), Blick zum Ball.
   * Ist dort Wasser oder eine Kante, wird die andere Seite versucht.
   */
  private stanceTarget(): { x: number; z: number; yaw: number } | null {
    const offset = this.sim.bal.shot.stanceOffset;
    const ball = this.ball.pos;
    for (const side of [1, -1]) {
      // Links der Zielrichtung (sin a, cos a) liegt (cos a, -sin a).
      const x = ball.x + Math.cos(this.aimYaw) * side * offset;
      const z = ball.z - Math.sin(this.aimYaw) * side * offset;
      if (this.sim.isSafeGround(x, z, this.pos.y)) return { x, z, yaw: wrapAngle(this.aimYaw - (side * Math.PI) / 2) };
    }
    return null;
  }

  /** Aufladen abbrechen, ohne zu schlagen (Stun, Sprung, Hechtsprung, Ball weg). */
  cancelCharge(): void {
    if (this.charge === null) return;
    this.charge = null;
    this.chargeTime = 0;
    this.sim.emit({ type: 'chargeCancel', playerId: this.id });
  }

  /**
   * Tröööte: Wer gerade auflädt, schlägt vor Schreck sofort – mit verzogener Richtung und Kraft.
   * Liefert false, wenn der Spieler nicht auflädt.
   */
  startle(yawError: number, powerMul: number): boolean {
    if (this.charge === null) return false;
    this.releaseShot(yawError, powerMul);
    return true;
  }

  private releaseShot(yawError = 0, powerMul = 1): void {
    const sim = this.sim;
    const s = sim.bal.shot;
    let power = Math.max(s.minPower, (this.charge ?? 0) * powerMul);
    let yaw = this.aimYaw + yawError;
    let sideAccel = 0;
    const boost = this.superShot;
    if (boost) {
      // Düsen-Driver: mehr Kraft, dafür streut die Richtung.
      this.superShot = null;
      yaw += (sim.rng() * 2 - 1) * boost.spreadDeg * DEG2RAD;
    }
    if (power > 1) {
      // Overcharge: mehr Kraft, aber zufälliger Seitendrall (Slice oder Hook).
      const over = (power - 1) / (s.overchargeMax - 1);
      const sign = sim.rng() < 0.5 ? -1 : 1;
      sideAccel = sign * over * s.overchargeSideAccel * (0.5 + 0.5 * sim.rng());
      yaw += sign * over * s.overchargeYawJitterDeg * DEG2RAD * sim.rng();
    }
    const velocity = shotVelocity(sim.bal, this.angleIndex, power, yaw);
    if (boost) {
      velocity.x *= boost.powerMul;
      velocity.y *= boost.powerMul;
      velocity.z *= boost.powerMul;
      power *= boost.powerMul;
    }
    this.ball.launch(velocity, sideAccel, this.id);
    this.reveal();
    this.strokes++;
    this.sinceShot = 0;
    this.shotCooldown = s.cooldown;
    this.charge = null;
    this.chargeTime = 0;
    sim.emit({
      type: 'shot',
      playerId: this.id,
      power,
      angleDeg: s.angles[this.angleIndex].deg,
      pos: { ...this.ball.pos },
      boosted: boost !== null,
    });
  }

  private checkHazards(): void {
    const sim = this.sim;
    const hole = sim.hole;
    const pos = this.pos;
    if (
      hole.waterLevel !== null &&
      pos.y < hole.waterLevel - sim.bal.respawn.playerWaterDepth &&
      !sim.isWaterFrozenAt(pos.x, pos.z)
    ) {
      sim.onHazard(this.id, 'water', 'player');
    } else if (pos.y < hole.killY) {
      sim.onHazard(this.id, 'abyss', 'player');
    } else if (!sim.terrain.inBounds(pos.x, pos.z, 0.5)) {
      sim.onHazard(this.id, 'outOfBounds', 'player');
    }
  }

  /** Tempo-Faktor aus Effekten: Schub nach einem Nahkampf-Treffer oder Espresso (der grössere zählt). */
  get speedMul(): number {
    const melee = this.meleeBoostLeft > 0 ? this.sim.bal.melee.speedBoost : 0;
    const espresso = this.espressoLeft > 0 ? this.espressoBonus : 0;
    const giant = this.giantLeft > 0 ? this.giantBonus : 0;
    return 1 + Math.max(melee, espresso, giant);
  }

  /** Nebelkerze vorbei (Zeit um, geschlagen, angegriffen, getroffen). */
  reveal(): void {
    if (this.invisibleLeft <= 0 && !this.hidden) return;
    const was = this.invisibleLeft > 0;
    this.invisibleLeft = 0;
    if (was) this.sim.emit({ type: 'reveal', playerId: this.id });
  }

  /** Unsichtbar (Nebelkerze): Items können den Spieler nicht anvisieren. */
  get hidden(): boolean {
    return this.invisibleLeft > 0;
  }

  /** Im Golfcart? */
  get riding(): boolean {
    return this.mode === 'driving' || this.mode === 'passenger';
  }

  /**
   * Frostbeule: einfrieren. Käseglocke und Unverwundbarkeit schützen. Liefert true, wenn es gewirkt hat.
   */
  freeze(seconds: number): boolean {
    if (!this.targetable || this.shieldLeft > 0 || this.invulnerableLeft > 0) return false;
    if (this.riding) this.sim.carts.eject(this);
    this.cancelCharge();
    this.reveal();
    this.mode = 'frozen';
    this.frozenLeft = Math.max(this.frozenLeft, seconds);
    this.stunLeft = 0;
    this.launched = false;
    this.diveLeft = 0;
    this.vel.x = this.vel.z = 0;
    this.sim.emit({ type: 'freeze', playerId: this.id, seconds });
    return true;
  }

  /** Weggeschubst (XXL-Brezel): Rückstoss ohne Stun. */
  shove(vx: number, vz: number, up: number): void {
    if (!this.targetable || this.riding || this.shieldLeft > 0) return;
    this.cancelCharge();
    this.vel.x = vx;
    this.vel.z = vz;
    this.vel.y = Math.max(this.vel.y, up);
    this.grounded = false;
    this.launched = true;
  }

  /** Vom Cart gesetzt: Position und Blickrichtung eines Mitfahrers. */
  ride(x: number, y: number, z: number, yaw: number): void {
    this.prevPos.x = this.pos.x;
    this.prevPos.y = this.pos.y;
    this.prevPos.z = this.pos.z;
    this.prevYaw = this.yaw;
    this.pos.x = x;
    this.pos.y = y;
    this.pos.z = z;
    this.yaw = yaw;
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.grounded = true;
    this.body.setNextKinematicTranslation({ x, y: y + this.halfHeight + SKIN, z });
  }

  /** Aus dem Cart steigen: neben dem Cart auf den Boden. */
  dismount(x: number, y: number, z: number): void {
    this.cartId = null;
    this.mode = 'normal';
    this.pos.x = this.prevPos.x = x;
    this.pos.y = this.prevPos.y = y;
    this.pos.z = this.prevPos.z = z;
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.body.setTranslation({ x, y: y + this.halfHeight + SKIN, z }, true);
    this.body.setNextKinematicTranslation({ x, y: y + this.halfHeight + SKIN, z });
  }

  /** Kann der Spieler gerade Ziel von Items sein? (nicht eingelocht, nicht im Reset) */
  get targetable(): boolean {
    return this.mode !== 'finished' && this.mode !== 'respawning';
  }

  /**
   * Treffer einstecken. Schutz in drei Stufen (balancing.protection): erster Treffer voller Stun, zweiter
   * innerhalb des Fensters halber Stun, dritter kein Stun, dafür kurz unverwundbar – so gibt es keine Stunlocks.
   * `dirX/dirZ` ist die Richtung des Rückstosses, `knockback` sein Tempo.
   */
  hit(stun: number, dirX: number, dirZ: number, knockback: number, kind: HitKind): HitResult {
    if (!this.targetable) return 'immune';
    if (this.shieldLeft > 0) return 'blocked';
    if (this.invulnerableLeft > 0) return 'immune';
    if (this.iframesLeft > 0 && DODGEABLE.has(kind)) return 'dodged';
    const sim = this.sim;
    this.reveal();
    if (this.riding) sim.carts.eject(this);
    const prot = sim.bal.protection;
    if (sim.time - this.lastHitAt > prot.window) this.hitCount = 0;
    this.hitCount++;
    this.lastHitAt = sim.time;
    if (this.hitCount >= 3) {
      this.hitCount = 0;
      this.invulnerableLeft = prot.invulnerableDuration;
      return 'protected';
    }
    this.cancelCharge();
    this.mode = 'stunned';
    this.stunLeft = Math.max(this.stunLeft, stun * (this.hitCount === 2 ? prot.secondHitStunMul : 1));
    this.espressoLeft = 0; // der Rausch ist vorbei
    this.frozenLeft = 0;
    this.launched = false;
    this.diveLeft = 0;
    const length = Math.hypot(dirX, dirZ);
    if (knockback > 0 && length > 1e-6) {
      this.vel.x = (dirX / length) * knockback;
      this.vel.z = (dirZ / length) * knockback;
      this.vel.y = Math.max(this.vel.y, sim.bal.melee.hop);
      this.grounded = false;
    }
    return 'stunned';
  }

  /** Riesensprung: mit festem Tempo in eine Richtung abheben. */
  launch(vx: number, vy: number, vz: number): void {
    this.cancelCharge();
    this.vel.x = vx;
    this.vel.y = vy;
    this.vel.z = vz;
    this.grounded = false;
    this.launched = true;
    this.coyote = 0;
    this.yaw = Math.atan2(vx, vz);
  }

  /** Schlägerschwung auslösen (Cooldown und Animation); die Treffer wertet SimWorld.melee aus. */
  swing(): void {
    this.cancelCharge();
    this.reveal();
    this.meleeCooldown = this.sim.bal.melee.cooldown;
    this.sinceMelee = 0;
  }

  /** Gewähltes Item wegwerfen. */
  dropItem(): void {
    this.items[this.selected] = null;
    this.selectFilledSlot();
  }

  /** Zum nächsten belegten Slot weiterschalten. */
  cycleItem(): void {
    for (let step = 1; step <= this.items.length; step++) {
      const index = (this.selected + step) % this.items.length;
      if (this.items[index]) {
        this.selected = index;
        return;
      }
    }
  }

  /** Ist der gewählte Slot leer, zum nächsten belegten wechseln. */
  selectFilledSlot(): void {
    if (this.items[this.selected]) return;
    const next = this.items.findIndex((item) => item !== null);
    if (next >= 0) this.selected = next;
  }

  /** Spieler wartet auf den Reset am Checkpoint. */
  beginRespawn(delay: number): void {
    if (this.riding) this.sim.carts.eject(this, false);
    this.cancelCharge();
    this.frozenLeft = 0;
    this.stunLeft = 0;
    this.launched = false;
    this.mode = 'respawning';
    this.respawnLeft = delay;
    this.vel.x = this.vel.y = this.vel.z = 0;
  }

  /** Eingelocht: Der Spieler wird Zuschauer. */
  finish(time: number): void {
    if (this.riding) this.sim.carts.eject(this);
    this.cancelCharge();
    this.invisibleLeft = 0;
    this.giantLeft = 0;
    this.blindLeft = 0;
    this.stunLeft = 0;
    this.shieldLeft = 0;
    this.locked = false;
    this.mode = 'finished';
    this.holedAt = time;
    this.vel.x = this.vel.z = 0;
  }

  /** Körper aus der Physikwelt entfernen. */
  dispose(): void {
    this.sim.world.removeRigidBody(this.body);
  }

  /** Sofort an eine Stelle setzen (Respawn, Lochstart). */
  teleport(x: number, y: number, z: number, yaw: number): void {
    this.pos.x = this.prevPos.x = x;
    this.pos.y = this.prevPos.y = y;
    this.pos.z = this.prevPos.z = z;
    this.yaw = this.prevYaw = this.aimYaw = this.prevAimYaw = yaw;
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.grounded = true;
    this.mode = 'normal';
    this.body.setTranslation({ x, y: y + this.halfHeight + SKIN, z }, true);
    this.body.setNextKinematicTranslation({ x, y: y + this.halfHeight + SKIN, z });
  }
}
