// Golfcarts (Item "Caddy-Karre"): Fahrer + bis zu 7 Mitfahrer, Rammen stunnt, Bälle prallen ab,
// im Wasser gehen alle Insassen zurück zum Checkpoint. Alle Zahlen stehen in items.json (caddykarre.params).

import { ITEMS_BY_ID, angleDiff, clamp, wrapAngle } from '@krawall/shared';
import type { PlayerId, Vec3 } from '@krawall/shared';
import { GROUP, RAPIER, groups } from './physics';
import type { PlayerSim } from './PlayerSim';
import type { SimWorld } from './SimWorld';
import type { PlayerIntent } from './types';

/** Halbe Masse des Carts: Länge (z), Breite (x), Höhe. */
const HALF_LENGTH = 1.5;
const HALF_WIDTH = 0.85;
const HALF_HEIGHT = 0.55;
/** Bälle prallen am Cart ab, Spieler laufen nicht hindurch. */
const CART_GROUPS = groups(GROUP.CART, GROUP.BALL | GROUP.PLAYER);
/** Sitzplätze relativ zur Cart-Mitte (x seitlich, z nach vorn): Fahrer vorn links, dann vorn rechts, hinten ... */
const SEATS: [number, number][] = [
  [0.42, 0.35],
  [-0.42, 0.35],
  [0.42, -0.55],
  [-0.42, -0.55],
  [0.42, -1.25],
  [-0.42, -1.25],
  [0, -1.25],
  [0, 0.35],
];
/** So weit darf man vom Cart weg sein, um einzusteigen (m). */
export const CART_ENTER_RANGE = 3.2;

export interface Cart {
  id: number;
  ownerId: PlayerId;
  pos: Vec3;
  prevPos: Vec3;
  yaw: number;
  prevYaw: number;
  /** Tempo entlang der Fahrtrichtung (m/s, negativ = rückwärts). */
  speed: number;
  steer: number;
  /** Sitz -> Spieler-Id (Sitz 0 = Fahrer). */
  seats: (PlayerId | null)[];
  age: number;
  frozenLeft: number;
  /** Wen das Cart gerade schon gerammt hat (nicht jeden Schritt neu). */
  rammed: Map<PlayerId, number>;
  body: RAPIER.RigidBody;
}

export class CartSystem {
  readonly carts: Cart[] = [];
  private nextId = 1;

  constructor(private readonly sim: SimWorld) {}

  private get params(): Record<string, number> {
    return ITEMS_BY_ID.get('caddykarre')?.params ?? {};
  }

  get(id: number | null): Cart | undefined {
    return id === null ? undefined : this.carts.find((c) => c.id === id);
  }

  /** Cart vor dem Spieler abstellen und ihn ans Steuer setzen. Liefert null, wenn dort kein Platz ist. */
  spawn(owner: PlayerSim): Cart | null {
    const sim = this.sim;
    const p = this.params;
    const yaw = owner.aimYaw;
    let x = owner.pos.x + Math.sin(yaw) * p.spawnDistance;
    let z = owner.pos.z + Math.cos(yaw) * p.spawnDistance;
    if (!sim.isSafeGround(x, z, owner.pos.y)) {
      // Vorn ist Wasser oder eine Kante: direkt beim Spieler.
      x = owner.pos.x;
      z = owner.pos.z;
    }
    const y = sim.groundY(x, z);
    const body = sim.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y + HALF_HEIGHT, z));
    sim.world.createCollider(
      RAPIER.ColliderDesc.cuboid(HALF_WIDTH, HALF_HEIGHT, HALF_LENGTH).setRestitution(0.6).setCollisionGroups(CART_GROUPS),
      body,
    );
    const cart: Cart = {
      id: this.nextId++,
      ownerId: owner.id,
      pos: { x, y, z },
      prevPos: { x, y, z },
      yaw,
      prevYaw: yaw,
      speed: 0,
      steer: 0,
      seats: new Array<PlayerId | null>(Math.min(SEATS.length, p.seats ?? 8)).fill(null),
      age: 0,
      frozenLeft: 0,
      rammed: new Map(),
      body,
    };
    this.setBody(cart);
    this.carts.push(cart);
    sim.emit({ type: 'cart', action: 'spawn', cartId: cart.id, playerId: owner.id, pos: { x, y, z } });
    this.enter(owner, cart);
    return cart;
  }

  /** Nächstes Cart mit freiem Platz in Reichweite. */
  enterable(player: PlayerSim): Cart | null {
    let best: Cart | null = null;
    let bestDist = CART_ENTER_RANGE;
    for (const cart of this.carts) {
      if (!cart.seats.includes(null)) continue;
      const d = Math.hypot(cart.pos.x - player.pos.x, cart.pos.z - player.pos.z);
      if (d < bestDist && Math.abs(cart.pos.y - player.pos.y) < 2) {
        bestDist = d;
        best = cart;
      }
    }
    return best;
  }

  /** Einsteigen: freier Fahrersitz zuerst, sonst der erste freie Platz. */
  enter(player: PlayerSim, cart: Cart): boolean {
    const seat = cart.seats.indexOf(null);
    if (seat < 0 || player.riding) return false;
    player.cancelCharge();
    cart.seats[seat] = player.id;
    player.cartId = cart.id;
    player.mode = seat === 0 ? 'driving' : 'passenger';
    player.sneaking = false;
    this.placeRider(cart, seat, player);
    this.sim.emit({ type: 'cart', action: 'enter', cartId: cart.id, playerId: player.id, pos: { ...cart.pos } });
    return true;
  }

  /** Aussteigen (oder herausgeschleudert werden): neben dem Cart auf sicheren Boden. */
  eject(player: PlayerSim, place = true): void {
    const cart = this.get(player.cartId);
    if (!cart) {
      player.cartId = null;
      if (player.riding) player.mode = 'normal';
      return;
    }
    const seat = cart.seats.indexOf(player.id);
    if (seat >= 0) cart.seats[seat] = null;
    // Steigt der Fahrer aus, rückt niemand nach – wer fahren will, steigt um.
    const side = seat >= 0 && SEATS[seat][0] < 0 ? -1 : 1;
    let x = cart.pos.x + Math.cos(cart.yaw) * side * (HALF_WIDTH + 0.7);
    let z = cart.pos.z - Math.sin(cart.yaw) * side * (HALF_WIDTH + 0.7);
    if (!this.sim.isSafeGround(x, z, cart.pos.y)) {
      x = cart.pos.x - Math.cos(cart.yaw) * side * (HALF_WIDTH + 0.7);
      z = cart.pos.z + Math.sin(cart.yaw) * side * (HALF_WIDTH + 0.7);
    }
    if (place) player.dismount(x, this.sim.groundY(x, z), z);
    else {
      player.cartId = null;
      player.mode = 'normal';
    }
    this.sim.emit({ type: 'cart', action: 'exit', cartId: cart.id, playerId: player.id, pos: { ...player.pos } });
  }

  /** Fahren: Joystick lenkt und gibt Gas (y), Gas/Bremse als Knöpfe. */
  step(dt: number, intents: ReadonlyMap<PlayerId, PlayerIntent>): void {
    const sim = this.sim;
    const p = this.params;
    for (let i = this.carts.length - 1; i >= 0; i--) {
      const cart = this.carts[i];
      cart.age += dt;
      cart.prevPos.x = cart.pos.x;
      cart.prevPos.y = cart.pos.y;
      cart.prevPos.z = cart.pos.z;
      cart.prevYaw = cart.yaw;
      for (const [id, left] of cart.rammed) {
        if (left - dt <= 0) cart.rammed.delete(id);
        else cart.rammed.set(id, left - dt);
      }
      if (cart.age >= p.lifetime) {
        this.remove(cart, 'gone');
        continue;
      }

      const driverId = cart.seats[0];
      const intent = driverId ? intents.get(driverId) : undefined;
      let throttle = 0;
      let steer = 0;
      if (intent && cart.frozenLeft <= 0) {
        throttle = intent.gas ? 1 : intent.brake ? -1 : clamp(intent.moveY, -1, 1);
        steer = clamp(intent.moveX, -1, 1);
      }
      if (cart.frozenLeft > 0) {
        cart.frozenLeft -= dt;
        cart.speed = 0;
      }
      // Gas, Bremse (gegen die Fahrtrichtung) und Rollwiderstand.
      const target = throttle > 0 ? throttle * p.speed : throttle < 0 ? throttle * p.reverseSpeed : 0;
      const rate = throttle !== 0 && Math.sign(target) !== Math.sign(cart.speed) && Math.abs(cart.speed) > 0.5 ? p.accel * 2.2 : p.accel;
      cart.speed += clamp(target - cart.speed, -rate * dt, rate * dt);
      // Lenken wirkt je schneller, desto stärker – im Stand dreht das Cart nicht.
      cart.steer += (steer - cart.steer) * Math.min(1, dt * 8);
      const grip = clamp(Math.abs(cart.speed) / 4, 0, 1);
      cart.yaw = wrapAngle(cart.yaw - cart.steer * p.turnRate * grip * Math.sign(cart.speed || 1) * dt);

      // Hindernis vor der Stossstange? Dann anhalten statt hindurchzufahren.
      const dirX = Math.sin(cart.yaw) * Math.sign(cart.speed || 1);
      const dirZ = Math.cos(cart.yaw) * Math.sign(cart.speed || 1);
      const step = cart.speed * dt;
      if (Math.abs(step) > 1e-4) {
        const from = { x: cart.pos.x, y: cart.pos.y + 0.6, z: cart.pos.z };
        const blocked = sim.rayStatic(from, { x: dirX, y: 0, z: dirZ }, HALF_LENGTH + Math.abs(step) + 0.1);
        if (blocked !== null) {
          cart.speed = 0;
        } else {
          cart.pos.x += Math.sin(cart.yaw) * step;
          cart.pos.z += Math.cos(cart.yaw) * step;
        }
      }
      // Rand des Felds: anhalten.
      if (!sim.terrain.inBounds(cart.pos.x, cart.pos.z, 2)) {
        cart.pos.x = cart.prevPos.x;
        cart.pos.z = cart.prevPos.z;
        cart.speed = 0;
      }
      // Dem Boden folgen (Brücken eingeschlossen), bergauf nicht durch Wände.
      const ground = sim.groundY(cart.pos.x, cart.pos.z);
      if (ground - cart.pos.y > 1.2) {
        cart.pos.x = cart.prevPos.x;
        cart.pos.z = cart.prevPos.z;
        cart.speed = 0;
      } else {
        cart.pos.y = ground > cart.pos.y ? ground : Math.max(ground, cart.pos.y - 9 * dt);
      }
      this.setBody(cart);

      // Ins Wasser gefahren: alle Insassen zurück, das Cart versinkt.
      const water = sim.hole.waterLevel;
      if (water !== null && cart.pos.y < water - 0.3 && !sim.isWaterFrozenAt(cart.pos.x, cart.pos.z)) {
        const riders = cart.seats.filter((id): id is PlayerId => id !== null);
        this.remove(cart, 'sink');
        for (const id of riders) sim.onHazard(id, 'water', 'player');
        continue;
      }

      cart.seats.forEach((id, seat) => {
        const rider = id ? sim.getPlayer(id) : undefined;
        if (rider) this.placeRider(cart, seat, rider);
      });
      this.ram(cart);
      this.bumpBalls(cart);
    }
  }

  /** Fussgänger vor dem Cart: Stun und Rückstoss. Der Hechtsprung weicht aus. */
  private ram(cart: Cart): void {
    const p = this.params;
    if (Math.abs(cart.speed) < p.ramMinSpeed) return;
    const sim = this.sim;
    const sin = Math.sin(cart.yaw);
    const cos = Math.cos(cart.yaw);
    for (const player of sim.players) {
      if (player.riding || !player.targetable || cart.rammed.has(player.id)) continue;
      const dx = player.pos.x - cart.pos.x;
      const dz = player.pos.z - cart.pos.z;
      // In Cart-Koordinaten: vorn/hinten (along) und seitlich (across).
      const along = dx * sin + dz * cos;
      const across = dx * cos - dz * sin;
      if (Math.abs(along) > HALF_LENGTH + 0.45 || Math.abs(across) > HALF_WIDTH + 0.45) continue;
      if (Math.abs(player.pos.y - cart.pos.y) > 1.8) continue;
      cart.rammed.set(player.id, 1);
      const push = Math.abs(cart.speed);
      const result = sim.hitPlayer(player, {
        by: cart.seats[0] ?? cart.ownerId,
        cause: 'caddykarre',
        kind: 'cart',
        stun: p.ramStun,
        knockback: push * 0.8,
        dirX: sin * Math.sign(cart.speed) + across * 0.3,
        dirZ: cos * Math.sign(cart.speed) - across * 0.3,
      });
      if (result !== 'dodged') {
        cart.speed *= 0.7;
        sim.emit({ type: 'cart', action: 'ram', cartId: cart.id, playerId: player.id, pos: { ...player.pos } });
      }
    }
  }

  /** Ruhende Bälle, die das Cart berührt, werden angeschubst (fliegende prallen über die Physik ab). */
  private bumpBalls(cart: Cart): void {
    if (Math.abs(cart.speed) < 1) return;
    const sin = Math.sin(cart.yaw);
    const cos = Math.cos(cart.yaw);
    for (const ball of this.sim.balls) {
      if (ball.phase !== 'resting') continue;
      const dx = ball.pos.x - cart.pos.x;
      const dz = ball.pos.z - cart.pos.z;
      if (Math.abs(dx * sin + dz * cos) > HALF_LENGTH + 0.25 || Math.abs(dx * cos - dz * sin) > HALF_WIDTH + 0.25) continue;
      const out = Math.hypot(dx, dz) || 1;
      const v = Math.abs(cart.speed) * 1.1;
      ball.push(sin * Math.sign(cart.speed) * v * 0.7 + (dx / out) * v * 0.5, 1.5, cos * Math.sign(cart.speed) * v * 0.7 + (dz / out) * v * 0.5);
    }
  }

  /** Frostbeule: Carts im Umkreis bleiben stehen. */
  freezeNear(x: number, z: number, radius: number, seconds: number): void {
    for (const cart of this.carts) {
      if (Math.hypot(cart.pos.x - x, cart.pos.z - z) <= radius + HALF_LENGTH) {
        cart.frozenLeft = seconds;
        cart.speed = 0;
      }
    }
  }

  private placeRider(cart: Cart, seat: number, rider: PlayerSim): void {
    const [sx, sz] = SEATS[seat];
    const sin = Math.sin(cart.yaw);
    const cos = Math.cos(cart.yaw);
    // Seitlich (cos, -sin) ist rechts aus Sicht des Carts negativ: +x = links.
    const x = cart.pos.x + cos * sx + sin * sz;
    const z = cart.pos.z - sin * sx + cos * sz;
    rider.ride(x, cart.pos.y + 0.45, z, cart.yaw);
  }

  private setBody(cart: Cart): void {
    const half = cart.yaw / 2;
    cart.body.setNextKinematicTranslation({ x: cart.pos.x, y: cart.pos.y + HALF_HEIGHT + 0.15, z: cart.pos.z });
    cart.body.setNextKinematicRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) });
  }

  private remove(cart: Cart, action: 'gone' | 'sink'): void {
    const sim = this.sim;
    for (const id of cart.seats) {
      const rider = id ? sim.getPlayer(id) : undefined;
      if (rider) this.eject(rider, action === 'gone');
    }
    sim.world.removeRigidBody(cart.body);
    this.carts.splice(this.carts.indexOf(cart), 1);
    sim.emit({ type: 'cart', action, cartId: cart.id, playerId: null, pos: { ...cart.pos } });
  }

  /** Spieler verlässt das Loch (Raum verlassen): Sitz freigeben. */
  forget(id: PlayerId): void {
    for (const cart of this.carts) {
      const seat = cart.seats.indexOf(id);
      if (seat >= 0) cart.seats[seat] = null;
    }
  }

  /** Richtung, aus der ein Cart kommt – für Bots, die ausweichen wollen. */
  static heading(cart: Cart, x: number, z: number): number {
    return Math.abs(angleDiff(cart.yaw, Math.atan2(x - cart.pos.x, z - cart.pos.z)));
  }
}
