// Item-System: Koffer an den Spawnpunkten des Lochs, Inventar, Zufallsvergabe mit Rubber-Banding
// und die Wirkung der Items. Alle Zahlen kommen aus items.json (params) und balancing.json (items).
//
// Alle 17 Items: Wirkungen stehen unten in HANDLERS, Objekte mit eigener Lebenszeit (Dackel, Minen,
// Frostbeulen, Luftschläge, Wolken) laufen in step().

import { DEG2RAD, ITEMS, ITEMS_BY_ID, angleDiff } from '@krawall/shared';
import type { ItemDef, ItemTier, PlayerId, Vec3 } from '@krawall/shared';
import type { PlayerSim } from './PlayerSim';
import type { SimWorld } from './SimWorld';

export interface Crate {
  index: number;
  pos: Vec3;
  /** Sekunden bis zum Wiedererscheinen; 0 = liegt bereit. */
  respawnLeft: number;
}

/** Suchdackel im Flug. */
export interface Rocket {
  id: number;
  ownerId: PlayerId;
  /** Erfasstes Ziel oder null (fliegt geradeaus). */
  targetId: PlayerId | null;
  pos: Vec3;
  /** Flugrichtung (Einheitsvektor). */
  dir: Vec3;
  age: number;
  /** Wer dem Dackel schon ausgewichen ist – den lässt er in Ruhe. */
  dodgedBy: PlayerId[];
}

/** Maulwurfshügel: Mine im Boden. */
export interface Mine {
  id: number;
  ownerId: PlayerId;
  pos: Vec3;
  /** Sekunden bis scharf. */
  armLeft: number;
}

/** Frostbeule im Flug. */
export interface FrostBomb {
  id: number;
  ownerId: PlayerId;
  pos: Vec3;
  vel: Vec3;
  age: number;
}

/** Himmelspost: Luftschlag nach Vorwarnung. */
export interface Strike {
  id: number;
  ownerId: PlayerId;
  pos: Vec3;
  left: number;
}

/** Miesepeter-Wolke: zieht zum nächsten Gegner und blitzt. */
export interface Cloud {
  id: number;
  ownerId: PlayerId;
  pos: Vec3;
  left: number;
  nextBolt: number;
}

type Handler = (system: ItemSystem, player: PlayerSim, params: Record<string, number>, target: { x: number; z: number } | null) => boolean;

/**
 * Was das gewählte Item gerade bewirken würde – für die Vorschau, solange die Item-Taste/-Karte gehalten wird.
 * line = Schuss bis `reach` · cone = Kegel · lock = sucht das Ziel selbst (Reichweite `range`)
 * jump = Landepunkt nach `range` m · throw = Wurf, landet nach `range` m und wirkt im Umkreis `radius`
 * place = wird vor die Füsse gelegt · area = Ziel auf der Karte (Kreis `radius` um `at`) · self = wirkt auf einen selbst.
 */
export interface ItemPreview {
  itemId: string;
  shape: 'line' | 'cone' | 'lock' | 'jump' | 'throw' | 'place' | 'area' | 'self';
  /** Wirkungsradius (throw, area), sonst 0. */
  radius: number;
  /** Zielpunkt (area), sonst null. */
  at: Vec3 | null;
  range: number;
  /** Öffnungswinkel des Kegels in Grad (nur cone). */
  coneDeg: number;
  /** Wie weit Schuss oder Strahl tatsächlich kommen (Deckung), sonst = range. */
  reach: number;
  /** Zielrichtung (rad). */
  yaw: number;
  /** Wen es treffen würde. */
  targets: PlayerId[];
}

/** Höhe über den Füssen, auf der Items wirken (Brust). */
const CHEST = 1.1;
const TIERS: ItemTier[] = ['common', 'rare', 'epic'];

export class ItemSystem {
  readonly crates: Crate[];
  readonly rockets: Rocket[] = [];
  readonly mines: Mine[] = [];
  readonly frostBombs: FrostBomb[] = [];
  readonly strikes: Strike[] = [];
  readonly clouds: Cloud[] = [];
  private nextEntityId = 1;
  /** Wann sich zwei Spieler (Riese -> Opfer) zuletzt geschubst haben. */
  private readonly shoveCooldown = new Map<string, number>();
  /** Ids der Items, die in diesem Loch aus Koffern kommen. Leer = keine Koffer. */
  enabled: string[];
  /** Lobby-Option (Eigene Regeln): Respawn der Koffer in s; null = Wert aus dem Balancing. */
  respawnTime: number | null = null;
  private nextRocketId = 1;

  constructor(readonly sim: SimWorld) {
    this.enabled = ITEMS.filter((item) => HANDLERS[item.id] !== undefined).map((item) => item.id);
    this.crates = sim.hole.itemSpawns.map((spawn, index) => ({
      index,
      pos: { x: spawn.x, y: sim.groundY(spawn.x, spawn.z) + 0.7, z: spawn.z },
      respawnLeft: 0,
    }));
  }

  /** Ist dieses Item schon umgesetzt? (Die übrigen stehen als Daten bereit.) */
  static implemented(id: string): boolean {
    return HANDLERS[id] !== undefined;
  }

  step(dt: number): void {
    const sim = this.sim;
    const radius = sim.bal.items.pickupRadius;
    if (this.enabled.length > 0) {
      for (const crate of this.crates) {
        if (crate.respawnLeft > 0) {
          crate.respawnLeft = Math.max(0, crate.respawnLeft - dt);
          continue;
        }
        // Einsammeln durch Darüberlaufen – wer zuerst da ist und einen Slot frei hat.
        for (const player of sim.players) {
          if (player.mode !== 'normal' && player.mode !== 'dive') continue;
          if (Math.hypot(player.pos.x - crate.pos.x, player.pos.z - crate.pos.z) > radius) continue;
          if (Math.abs(player.pos.y - crate.pos.y) > 2.5) continue;
          const itemId = this.roll(player);
          if (!itemId || !this.give(player, itemId)) continue;
          crate.respawnLeft = this.respawnTime ?? sim.bal.items.respawnTime;
          sim.emit({ type: 'pickup', playerId: player.id, itemId, pos: { ...crate.pos } });
          break;
        }
      }
    }
    this.stepRockets(dt);
    this.stepMines(dt);
    this.stepFrost(dt);
    this.stepStrikes(dt);
    this.stepClouds(dt);
    this.stepGiants(dt);
  }

  /** Neue, eindeutige Id für Objekte (Minen, Wolken, ...). */
  newId(): number {
    return this.nextEntityId++;
  }

  /** Item in den ersten freien Slot legen. false, wenn alle Slots belegt sind. */
  give(player: PlayerSim, itemId: string): boolean {
    const free = player.items.indexOf(null);
    if (free < 0) return false;
    const params = ITEMS_BY_ID.get(itemId)?.params ?? {};
    player.items[free] = { id: itemId, charges: params.charges ?? params.shots ?? params.count ?? 1 };
    player.selectFilledSlot();
    return true;
  }

  /**
   * Zufälliges Item für einen Spieler. Gewichte je Seltenheit aus dem Balancing; wer weiter vom Loch
   * entfernt ist als die anderen, bekommt eher seltene Items (Rubber-Banding, linear nach Distanz).
   */
  roll(player: PlayerSim): string | null {
    const sim = this.sim;
    const pool = this.enabled.map((id) => ITEMS_BY_ID.get(id)).filter((item): item is ItemDef => item !== undefined);
    if (pool.length === 0) return null;
    const weights = { ...sim.bal.items.tierWeights };
    const behind = this.behindFactor(player);
    weights.rare += sim.bal.items.rubberBand.rareBonus * behind;
    weights.epic += sim.bal.items.rubberBand.epicBonus * behind;
    // Seltenheiten ohne Item (in dieser Ausbaustufe: Epic) fallen aus der Wahl.
    const tiers = TIERS.filter((tier) => pool.some((item) => item.tier === tier));
    let pick = sim.rng() * tiers.reduce((sum, tier) => sum + weights[tier], 0);
    let chosen = tiers[tiers.length - 1];
    for (const tier of tiers) {
      pick -= weights[tier];
      if (pick < 0) {
        chosen = tier;
        break;
      }
    }
    const candidates = pool.filter((item) => item.tier === chosen);
    return candidates[Math.floor(sim.rng() * candidates.length)].id;
  }

  /** 0 = am nächsten am Loch, 1 = am weitesten weg (gemessen am Ball, unter allen, die noch spielen). */
  behindFactor(player: PlayerSim): number {
    const hole = this.sim.holePos;
    const dist = (p: PlayerSim) => Math.hypot(hole.x - p.ball.pos.x, hole.z - p.ball.pos.z);
    const active = this.sim.players.filter((p) => p.mode !== 'finished');
    if (active.length < 2 || !active.includes(player)) return 0;
    const all = active.map(dist);
    const min = Math.min(...all);
    const max = Math.max(...all);
    return max - min < 1 ? 0 : (dist(player) - min) / (max - min);
  }

  /** Gewähltes Item einsetzen. Liefert false, wenn der Slot leer ist oder das Item gerade nicht geht. */
  use(player: PlayerSim, target: { x: number; z: number } | null = null): boolean {
    const item = player.items[player.selected];
    if (!item) return false;
    const def = ITEMS_BY_ID.get(item.id);
    const handler = HANDLERS[item.id];
    if (!def || !handler || !handler(this, player, def.params, target)) return false;
    player.sinceItem = 0;
    player.lastItem = item.id;
    // Wer angreift, zeigt sich (Nebelkerze vorbei) – Schutz-Items nicht.
    if (def.combat && def.category === 'angriff') player.reveal();
    item.charges--;
    if (item.charges <= 0) {
      player.items[player.selected] = null;
      player.selectFilledSlot();
    }
    this.sim.emit({ type: 'itemUse', playerId: player.id, itemId: item.id, pos: { ...player.pos } });
    return true;
  }

  // ───────────────────────── Vorschau ─────────────────────────

  /** Vorschau für das gewählte Item des Spielers oder null (Slot leer). */
  preview(player: PlayerSim): ItemPreview | null {
    const slot = player.items[player.selected];
    const def = slot ? ITEMS_BY_ID.get(slot.id) : undefined;
    if (!def) return null;
    const params = def.params;
    const base = { itemId: def.id, range: 0, coneDeg: 0, reach: 0, yaw: player.aimYaw, targets: [] as PlayerId[], radius: 0, at: null as Vec3 | null };
    switch (def.id) {
      case 'korkenknaller': {
        const shot = this.aimShot(player, params);
        return { ...base, shape: 'line', range: params.range, reach: shot.reach, targets: shot.target && !shot.blocked ? [shot.target.id] : [] };
      }
      case 'troeoete':
        return { ...base, shape: 'cone', range: params.range, reach: params.range, coneDeg: params.coneDeg, targets: this.inCone(player, params.range, params.coneDeg).map((p) => p.id) };
      case 'suchdackel': {
        const target = this.nearestOpponent(player, params.lockRange);
        return { ...base, shape: 'lock', range: params.lockRange, reach: params.lockRange, targets: target ? [target.id] : [] };
      }
      case 'adlerauge': {
        const shot = this.aimShot(player, params);
        return { ...base, shape: 'line', range: params.range, reach: shot.reach, targets: shot.target && !shot.blocked ? [shot.target.id] : [] };
      }
      case 'flummitreter':
        return { ...base, shape: 'jump', range: params.distance, reach: params.distance };
      case 'donnerbuechse':
      case 'paparazzo': {
        const victims = this.inCone(player, params.range, params.coneDeg, def.id === 'donnerbuechse');
        return { ...base, shape: 'cone', range: params.range, reach: params.range, coneDeg: params.coneDeg, targets: victims.map((p) => p.id) };
      }
      case 'frostbeule': {
        const range = this.throwRange(params);
        const lx = player.pos.x + Math.sin(player.aimYaw) * range;
        const lz = player.pos.z + Math.cos(player.aimYaw) * range;
        const targets = this.sim.players.filter((o) => o !== player && this.canTarget(o, player.id) && Math.hypot(o.pos.x - lx, o.pos.z - lz) <= params.radius);
        return { ...base, shape: 'throw', range, reach: range, radius: params.radius, targets: targets.map((p) => p.id) };
      }
      case 'himmelspost':
      case 'miesepeterwolke': {
        const at = this.mapTarget(player, params, null);
        const radius = params.radius;
        const targets = this.sim.players.filter((o) => o !== player && this.canTarget(o, player.id) && Math.hypot(o.pos.x - at.x, o.pos.z - at.z) <= radius);
        return { ...base, shape: 'area', range: params.range, reach: params.range, radius, at, targets: targets.map((p) => p.id) };
      }
      case 'maulwurfshuegel':
      case 'caddykarre':
        return { ...base, shape: 'place', range: params.spawnDistance ?? 1, reach: params.spawnDistance ?? 1 };
      default:
        return { ...base, shape: 'self' };
    }
  }

  /** Kann ein Item diesen Spieler gerade anvisieren? (treffbar und nicht unsichtbar) */
  canTarget(other: PlayerSim, by?: PlayerId | null): boolean {
    return other.targetable && !other.hidden && !this.sim.allies(by, other.id);
  }

  /** Wurfweite der Frostbeule auf ebenem Boden. */
  throwRange(params: Record<string, number>): number {
    const g = this.sim.bal.world.gravity;
    const a = params.throwAngleDeg * DEG2RAD;
    return (params.throwSpeed * params.throwSpeed * Math.sin(2 * a)) / g;
  }

  /**
   * Zielpunkt für Karten-Items: vom Handy gewählt, sonst der nächste sichtbare Gegner, sonst 25 m voraus.
   * Immer innerhalb der Reichweite und im Feld.
   */
  mapTarget(player: PlayerSim, params: Record<string, number>, target: { x: number; z: number } | null): Vec3 {
    let x: number;
    let z: number;
    if (target) {
      x = target.x;
      z = target.z;
    } else {
      const enemy = this.nearestOpponent(player, params.range);
      x = enemy ? enemy.pos.x : player.pos.x + Math.sin(player.aimYaw) * 25;
      z = enemy ? enemy.pos.z : player.pos.z + Math.cos(player.aimYaw) * 25;
    }
    const dx = x - player.pos.x;
    const dz = z - player.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > params.range) {
      x = player.pos.x + (dx / d) * params.range;
      z = player.pos.z + (dz / d) * params.range;
    }
    const t = this.sim.terrain;
    x = Math.max(t.minX + 1, Math.min(t.maxX - 1, x));
    z = Math.max(t.minZ + 1, Math.min(t.maxZ - 1, z));
    return { x, y: this.sim.groundY(x, z), z };
  }

  /**
   * Explosion: stunnt alle im Umkreis (Deckung zählt nicht) und schubst Bälle weg.
   * Liefert die Getroffenen.
   */
  blast(pos: Vec3, radius: number, stun: number, knockback: number, by: PlayerId | null, cause: string): PlayerId[] {
    const sim = this.sim;
    const victims: PlayerId[] = [];
    for (const player of sim.players) {
      if (!player.targetable) continue;
      const dx = player.pos.x - pos.x;
      const dz = player.pos.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > radius || Math.abs(player.pos.y - pos.y) > radius) continue;
      const result = sim.hitPlayer(player, { by, cause, kind: 'blast', stun, knockback: knockback * (1 - (d / radius) * 0.5), dirX: d > 0.1 ? dx : 1, dirZ: d > 0.1 ? dz : 0 });
      if (result === 'stunned') victims.push(player.id);
    }
    for (const ball of sim.balls) {
      if (ball.phase !== 'resting' && ball.phase !== 'moving') continue;
      const dx = ball.pos.x - pos.x;
      const dz = ball.pos.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > radius || d < 1e-3) continue;
      const v = knockback * 0.6 * (1 - d / radius);
      ball.push((dx / d) * v, v * 0.5, (dz / d) * v);
    }
    return victims;
  }

  /** Alle treffbaren Gegner im Kegel vor dem Spieler. */
  inCone(player: PlayerSim, range: number, coneDeg: number, cover = false): PlayerSim[] {
    const half = (coneDeg * DEG2RAD) / 2;
    return this.sim.players.filter((other) => {
      if (other === player || !this.canTarget(other, player.id)) return false;
      const dx = other.pos.x - player.pos.x;
      const dz = other.pos.z - player.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > range) return false;
      if (Math.abs(angleDiff(player.aimYaw, Math.atan2(dx, dz))) > half) return false;
      if (cover && d > 0.5) {
        const from = { x: player.pos.x, y: player.pos.y + CHEST, z: player.pos.z };
        const dy = other.pos.y - player.pos.y;
        const len = Math.hypot(dx, dy, dz);
        if (this.sim.rayStatic(from, { x: dx / len, y: dy / len, z: dz / len }, len) !== null) return false;
      }
      return true;
    });
  }

  /**
   * Schuss in Blickrichtung mit Zielhilfe: der Gegner mit der kleinsten Abweichung im Hilfskegel.
   * Liefert Richtung, Reichweite bis zur ersten Deckung und ob die Deckung den Treffer verhindert.
   */
  aimShot(player: PlayerSim, params: Record<string, number>): { from: Vec3; dir: Vec3; reach: number; target: PlayerSim | null; blocked: boolean } {
    const from = { x: player.pos.x, y: player.pos.y + CHEST, z: player.pos.z };
    let target: PlayerSim | null = null;
    let bestAngle = params.assistDeg * DEG2RAD;
    for (const other of this.sim.players) {
      if (other === player || !this.canTarget(other, player.id)) continue;
      const dx = other.pos.x - player.pos.x;
      const dz = other.pos.z - player.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > params.range || dist < 0.1) continue;
      const angle = Math.abs(angleDiff(player.aimYaw, Math.atan2(dx, dz)));
      if (angle <= bestAngle) {
        bestAngle = angle;
        target = other;
      }
    }
    let dir = { x: Math.sin(player.aimYaw), y: 0, z: Math.cos(player.aimYaw) };
    let reach = params.range;
    if (target) {
      const dx = target.pos.x - from.x;
      const dy = target.pos.y + CHEST - from.y;
      const dz = target.pos.z - from.z;
      reach = Math.hypot(dx, dy, dz);
      dir = { x: dx / reach, y: dy / reach, z: dz / reach };
    }
    // Deckung zählt: Hinter Bäumen, Felsen und Hügeln ist man sicher.
    const blockedAt = this.sim.rayStatic(from, dir, reach);
    if (blockedAt !== null) reach = blockedAt;
    return { from, dir, reach, target, blocked: blockedAt !== null };
  }

  // ───────────────────────── Suchdackel ─────────────────────────

  /** Nächster Gegner in Reichweite, der gerade treffbar ist. */
  nearestOpponent(player: PlayerSim, range: number): PlayerSim | null {
    let best: PlayerSim | null = null;
    let bestDist = range;
    for (const other of this.sim.players) {
      if (other === player || !this.canTarget(other, player.id)) continue;
      const d = Math.hypot(other.pos.x - player.pos.x, other.pos.y - player.pos.y, other.pos.z - player.pos.z);
      if (d <= bestDist) {
        bestDist = d;
        best = other;
      }
    }
    return best;
  }

  spawnRocket(owner: PlayerSim, params: Record<string, number>): void {
    const sin = Math.sin(owner.aimYaw);
    const cos = Math.cos(owner.aimYaw);
    const target = this.nearestOpponent(owner, params.lockRange);
    this.rockets.push({
      id: this.nextRocketId++,
      ownerId: owner.id,
      targetId: target ? target.id : null,
      pos: { x: owner.pos.x + sin, y: owner.pos.y + CHEST, z: owner.pos.z + cos },
      dir: { x: sin, y: 0, z: cos },
      age: 0,
      dodgedBy: [],
    });
    if (target) this.sim.emit({ type: 'lockOn', playerId: target.id, by: owner.id });
  }

  private stepRockets(dt: number): void {
    const sim = this.sim;
    const params = ITEMS_BY_ID.get('suchdackel')?.params;
    for (const player of sim.players) player.locked = false;
    if (!params) return;
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const rocket = this.rockets[i];
      rocket.age += dt;
      const target = rocket.targetId ? sim.getPlayer(rocket.targetId) : undefined;
      if (target && this.canTarget(target, rocket.ownerId)) {
        target.locked = true;
        // Zum Ziel eindrehen – aber nur so schnell, wie der Dackel wenden kann.
        const tx = target.pos.x - rocket.pos.x;
        const ty = target.pos.y + CHEST - rocket.pos.y;
        const tz = target.pos.z - rocket.pos.z;
        const length = Math.hypot(tx, ty, tz) || 1;
        const dot = (rocket.dir.x * tx + rocket.dir.y * ty + rocket.dir.z * tz) / length;
        const angle = Math.acos(Math.max(-1, Math.min(1, dot)));
        const t = angle > 1e-4 ? Math.min(1, (params.turnRate * dt) / angle) : 1;
        rocket.dir.x += (tx / length - rocket.dir.x) * t;
        rocket.dir.y += (ty / length - rocket.dir.y) * t;
        rocket.dir.z += (tz / length - rocket.dir.z) * t;
        const norm = Math.hypot(rocket.dir.x, rocket.dir.y, rocket.dir.z) || 1;
        rocket.dir.x /= norm;
        rocket.dir.y /= norm;
        rocket.dir.z /= norm;
      } else {
        rocket.targetId = null;
      }

      // Hindernis auf dem Weg (Baum, Fels, Steg, Hang)?
      const step = params.speed * dt;
      const blocked = sim.rayStatic(rocket.pos, rocket.dir, step + 0.2);
      rocket.pos.x += rocket.dir.x * step;
      rocket.pos.y += rocket.dir.y * step;
      rocket.pos.z += rocket.dir.z * step;
      // Knapp über dem Gelände bleiben, statt in den nächsten Hügel zu fliegen.
      const floor = sim.terrain.heightAt(rocket.pos.x, rocket.pos.z) + 0.7;
      const water = sim.hole.waterLevel;
      const minY = water !== null ? Math.max(floor, water + 0.7) : floor;
      let end: 'hit' | 'obstacle' | 'expired' | null = null;
      if (rocket.pos.y < minY) {
        rocket.pos.y = minY;
        if (rocket.dir.y < 0) rocket.dir.y = 0;
      } else if (blocked !== null) {
        end = 'obstacle';
      }
      if (!end && (rocket.age > params.lifetime || !sim.terrain.inBounds(rocket.pos.x, rocket.pos.z, 0))) end = 'expired';

      // Treffer: jeder in Reichweite – nach kurzer Zeit auch der Schütze selbst.
      if (!end) {
        for (const player of sim.players) {
          if (!player.targetable) continue;
          if (player.id === rocket.ownerId && rocket.age < params.armTime) continue;
          if (rocket.dodgedBy.includes(player.id)) continue;
          const d = Math.hypot(player.pos.x - rocket.pos.x, player.pos.y + CHEST - rocket.pos.y, player.pos.z - rocket.pos.z);
          if (d > params.hitRadius) continue;
          const result = sim.hitPlayer(player, {
            by: rocket.ownerId,
            cause: 'suchdackel',
            kind: 'projectile',
            stun: params.stun,
            knockback: params.knockback,
            dirX: rocket.dir.x,
            dirZ: rocket.dir.z,
          });
          if (result === 'dodged') {
            // Ausgewichen: Der Dackel verliert die Spur und fliegt geradeaus weiter.
            rocket.dodgedBy.push(player.id);
            if (rocket.targetId === player.id) rocket.targetId = null;
            continue;
          }
          end = 'hit';
          break;
        }
      }
      if (end) {
        sim.emit({ type: 'rocketEnd', pos: { ...rocket.pos }, reason: end });
        this.rockets.splice(i, 1);
      }
    }
  }

  // ───────────────────────── Maulwurfshügel ─────────────────────────

  placeMine(owner: PlayerSim): boolean {
    const x = owner.pos.x - Math.sin(owner.yaw) * 0.6;
    const z = owner.pos.z - Math.cos(owner.yaw) * 0.6;
    if (!this.sim.isSafeGround(x, z, owner.pos.y) || owner.riding || !owner.grounded) return false;
    const params = ITEMS_BY_ID.get('maulwurfshuegel')?.params ?? {};
    const mine: Mine = { id: this.newId(), ownerId: owner.id, pos: { x, y: this.sim.groundY(x, z), z }, armLeft: params.armDelay ?? 1 };
    this.mines.push(mine);
    this.sim.emit({ type: 'mine', action: 'placed', id: mine.id, pos: { ...mine.pos }, playerId: owner.id });
    return true;
  }

  /** Mine in Reichweite eines schleichenden Spielers (zum Entschärfen). */
  defusableMine(player: PlayerSim): Mine | null {
    let best: Mine | null = null;
    let bestDist = 1.9;
    for (const mine of this.mines) {
      const d = Math.hypot(mine.pos.x - player.pos.x, mine.pos.z - player.pos.z);
      if (d < bestDist && Math.abs(mine.pos.y - player.pos.y) < 1.2) {
        bestDist = d;
        best = mine;
      }
    }
    return best;
  }

  defuse(mine: Mine, player: PlayerSim): void {
    this.mines.splice(this.mines.indexOf(mine), 1);
    this.sim.emit({ type: 'mine', action: 'defused', id: mine.id, pos: { ...mine.pos }, playerId: player.id });
  }

  /** Mine hochgehen lassen (betreten, angeschossen). */
  detonateMine(mine: Mine, by: PlayerId | null): void {
    const index = this.mines.indexOf(mine);
    if (index < 0) return;
    this.mines.splice(index, 1);
    const params = ITEMS_BY_ID.get('maulwurfshuegel')?.params ?? {};
    this.sim.emit({ type: 'mine', action: 'boom', id: mine.id, pos: { ...mine.pos }, playerId: by });
    this.blast(mine.pos, params.blastRadius, params.stun, params.knockback, mine.ownerId, 'maulwurfshuegel');
  }

  private stepMines(dt: number): void {
    const params = ITEMS_BY_ID.get('maulwurfshuegel')?.params;
    if (!params) return;
    for (const mine of [...this.mines]) {
      if (mine.armLeft > 0) {
        mine.armLeft -= dt;
        if (mine.armLeft <= 0) this.sim.emit({ type: 'mine', action: 'armed', id: mine.id, pos: { ...mine.pos }, playerId: mine.ownerId });
        continue;
      }
      // Wer schleicht, löst nicht aus, der Leger selbst auch nicht. Carts schon.
      const stepper = this.sim.players.find(
        (p) =>
          p.targetable &&
          p.id !== mine.ownerId &&
          !this.sim.allies(mine.ownerId, p.id) &&
          !p.sneaking &&
          (p.grounded || p.riding) &&
          Math.hypot(p.pos.x - mine.pos.x, p.pos.z - mine.pos.z) <= params.triggerRadius * (p.riding ? 1.6 : 1) * Math.max(1, p.giantScale * 0.7) &&
          Math.abs(p.pos.y - mine.pos.y) < 1.2,
      );
      const cart = this.sim.carts.carts.find((c) => Math.hypot(c.pos.x - mine.pos.x, c.pos.z - mine.pos.z) <= params.triggerRadius + 1.2);
      if (stepper) this.detonateMine(mine, stepper.id);
      else if (cart) this.detonateMine(mine, cart.seats[0] ?? null);
    }
  }

  /** Schuss entlang einer Linie: Minen darauf gehen hoch (Korkenknaller, Adlerauge, Donnerbüchse). */
  shootMines(from: Vec3, dir: Vec3, reach: number, by: PlayerId): void {
    for (const mine of [...this.mines]) {
      const mx = mine.pos.x - from.x;
      const mz = mine.pos.z - from.z;
      const h = Math.hypot(dir.x, dir.z) || 1;
      const along = (mx * dir.x + mz * dir.z) / h;
      if (along < 0 || along > reach * h + 0.5) continue;
      const across = Math.abs(mx * (dir.z / h) - mz * (dir.x / h));
      if (across < 0.9) this.detonateMine(mine, by);
    }
  }

  // ───────────────────────── Frostbeule ─────────────────────────

  throwFrost(owner: PlayerSim, params: Record<string, number>): void {
    const a = params.throwAngleDeg * DEG2RAD;
    const v = params.throwSpeed;
    const sin = Math.sin(owner.aimYaw);
    const cos = Math.cos(owner.aimYaw);
    this.frostBombs.push({
      id: this.newId(),
      ownerId: owner.id,
      pos: { x: owner.pos.x + sin * 0.6, y: owner.pos.y + 1.6, z: owner.pos.z + cos * 0.6 },
      vel: { x: sin * Math.cos(a) * v, y: Math.sin(a) * v, z: cos * Math.cos(a) * v },
      age: 0,
    });
  }

  private stepFrost(dt: number): void {
    const sim = this.sim;
    const params = ITEMS_BY_ID.get('frostbeule')?.params;
    if (!params) return;
    const g = sim.bal.world.gravity;
    for (let i = this.frostBombs.length - 1; i >= 0; i--) {
      const bomb = this.frostBombs[i];
      bomb.age += dt;
      bomb.vel.y -= g * dt;
      const speed = Math.hypot(bomb.vel.x, bomb.vel.y, bomb.vel.z);
      const dir = { x: bomb.vel.x / speed, y: bomb.vel.y / speed, z: bomb.vel.z / speed };
      const blocked = sim.rayStatic(bomb.pos, dir, speed * dt + 0.15);
      if (blocked !== null) {
        bomb.pos.x += dir.x * blocked;
        bomb.pos.y += dir.y * blocked;
        bomb.pos.z += dir.z * blocked;
      } else {
        bomb.pos.x += bomb.vel.x * dt;
        bomb.pos.y += bomb.vel.y * dt;
        bomb.pos.z += bomb.vel.z * dt;
      }
      const water = sim.hole.waterLevel;
      const onWater = water !== null && bomb.pos.y <= water + 0.1 && !sim.isWaterFrozenAt(bomb.pos.x, bomb.pos.z);
      const hitPlayer = sim.players.some(
        (p) => p.id !== bomb.ownerId && p.targetable && Math.hypot(p.pos.x - bomb.pos.x, p.pos.z - bomb.pos.z) < 0.7 && bomb.pos.y > p.pos.y && bomb.pos.y < p.pos.y + 2,
      );
      const outside = !sim.terrain.inBounds(bomb.pos.x, bomb.pos.z, 0) || bomb.pos.y < sim.hole.killY;
      if (blocked === null && !onWater && !hitPlayer && bomb.age < params.fuse && !outside) continue;
      this.frostBombs.splice(i, 1);
      if (outside) continue;
      if (onWater && water !== null) bomb.pos.y = water;
      this.frostBurst(bomb.pos, params, bomb.ownerId);
    }
  }

  /** Frost-Explosion: friert Spieler, Bälle und Carts ein; Wasser wird zu Eis. */
  private frostBurst(pos: Vec3, params: Record<string, number>, ownerId: PlayerId): void {
    const sim = this.sim;
    const r = params.radius;
    for (const player of sim.players) {
      if (player.id === ownerId || sim.allies(ownerId, player.id)) continue;
      if (Math.hypot(player.pos.x - pos.x, player.pos.z - pos.z) > r || Math.abs(player.pos.y - pos.y) > r) continue;
      if (player.freeze(params.freeze)) sim.emit({ type: 'hit', playerId: player.id, by: ownerId, cause: 'frostbeule', result: 'stunned', stun: params.freeze, pos: { ...player.pos } });
    }
    for (const ball of sim.balls) {
      if (ball.phase !== 'resting' && ball.phase !== 'moving') continue;
      if (Math.hypot(ball.pos.x - pos.x, ball.pos.z - pos.z) <= r && Math.abs(ball.pos.y - pos.y) <= r) ball.freeze(params.freeze);
    }
    sim.carts.freezeNear(pos.x, pos.z, r, params.freeze);
    const water = sim.freezeWater(pos.x, pos.z, r, params.iceDuration);
    sim.emit({ type: 'frost', pos: { ...pos }, radius: r, water });
  }

  // ───────────────────────── Himmelspost ─────────────────────────

  private stepStrikes(dt: number): void {
    const params = ITEMS_BY_ID.get('himmelspost')?.params;
    if (!params) return;
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const strike = this.strikes[i];
      strike.left -= dt;
      if (strike.left > 0) continue;
      this.strikes.splice(i, 1);
      this.sim.emit({ type: 'strike', action: 'boom', id: strike.id, pos: { ...strike.pos }, radius: params.radius, playerId: strike.ownerId });
      this.blast(strike.pos, params.radius, params.stun, params.knockback, strike.ownerId, 'himmelspost');
      for (const mine of [...this.mines]) {
        if (Math.hypot(mine.pos.x - strike.pos.x, mine.pos.z - strike.pos.z) <= params.radius) this.detonateMine(mine, strike.ownerId);
      }
    }
  }

  // ───────────────────────── Miesepeter-Wolke ─────────────────────────

  private stepClouds(dt: number): void {
    const sim = this.sim;
    const params = ITEMS_BY_ID.get('miesepeterwolke')?.params;
    if (!params) return;
    for (let i = this.clouds.length - 1; i >= 0; i--) {
      const cloud = this.clouds[i];
      cloud.left -= dt;
      if (cloud.left <= 0) {
        this.clouds.splice(i, 1);
        continue;
      }
      // Zieht langsam zum nächsten sichtbaren Gegner des Werfers.
      let best: PlayerSim | null = null;
      let bestDist = 40;
      for (const p of sim.players) {
        if (p.id === cloud.ownerId || !this.canTarget(p, cloud.ownerId)) continue;
        const d = Math.hypot(p.pos.x - cloud.pos.x, p.pos.z - cloud.pos.z);
        if (d < bestDist) {
          bestDist = d;
          best = p;
        }
      }
      if (best && bestDist > 0.2) {
        const step = Math.min(bestDist, params.drift * dt);
        cloud.pos.x += ((best.pos.x - cloud.pos.x) / bestDist) * step;
        cloud.pos.z += ((best.pos.z - cloud.pos.z) / bestDist) * step;
      }
      cloud.pos.y = sim.groundY(cloud.pos.x, cloud.pos.z) + 9;
      cloud.nextBolt -= dt;
      if (cloud.nextBolt > 0) continue;
      cloud.nextBolt = params.interval;
      const ground = { x: cloud.pos.x, y: sim.groundY(cloud.pos.x, cloud.pos.z), z: cloud.pos.z };
      sim.emit({ type: 'bolt', pos: ground, radius: params.radius, from: { ...cloud.pos } });
      for (const p of sim.players) {
        if (p.id === cloud.ownerId || !p.targetable) continue;
        const dx = p.pos.x - ground.x;
        const dz = p.pos.z - ground.z;
        if (Math.hypot(dx, dz) > params.radius) continue;
        sim.hitPlayer(p, { by: cloud.ownerId, cause: 'miesepeterwolke', kind: 'blast', stun: params.stun, knockback: params.knockback, dirX: dx || 1, dirZ: dz });
      }
    }
  }

  // ───────────────────────── XXL-Brezel ─────────────────────────

  /** Riesen schubsen alle, die sie berühren, und kicken Bälle weg. */
  private stepGiants(dt: number): void {
    const sim = this.sim;
    const params = ITEMS_BY_ID.get('xxlbrezel')?.params;
    for (const [key, left] of this.shoveCooldown) {
      if (left - dt <= 0) this.shoveCooldown.delete(key);
      else this.shoveCooldown.set(key, left - dt);
    }
    if (!params) return;
    const baseR = sim.bal.player.radius;
    for (const giant of sim.players) {
      if (giant.giantLeft <= 0 || giant.riding || !giant.targetable) continue;
      const reach = baseR * giant.giantScale + baseR;
      for (const other of sim.players) {
        if (other === giant || !other.targetable || other.riding || sim.allies(giant.id, other.id)) continue;
        const dx = other.pos.x - giant.pos.x;
        const dz = other.pos.z - giant.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > reach || Math.abs(other.pos.y - giant.pos.y) > 2 * giant.giantScale) continue;
        const key = giant.id + '>' + other.id;
        if (this.shoveCooldown.has(key)) continue;
        this.shoveCooldown.set(key, 0.6);
        const nx = d > 0.05 ? dx / d : Math.sin(giant.yaw);
        const nz = d > 0.05 ? dz / d : Math.cos(giant.yaw);
        other.shove(nx * params.pushForce, nz * params.pushForce, 4);
        sim.emit({ type: 'shove', playerId: other.id, by: giant.id, pos: { ...other.pos } });
      }
      for (const ball of sim.balls) {
        if (ball.phase !== 'resting') continue;
        const dx = ball.pos.x - giant.pos.x;
        const dz = ball.pos.z - giant.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > reach || d < 1e-3) continue;
        ball.push((dx / d) * params.pushForce * 0.6, 2, (dz / d) * params.pushForce * 0.6);
      }
    }
  }
}

// ───────────────────────── Wirkungen ─────────────────────────

const HANDLERS: Record<string, Handler | undefined> = {
  /** Doppelter Espresso: schneller, bis die Zeit um ist oder ein Treffer sitzt. */
  espresso(_system, player, params) {
    player.espressoLeft = params.duration;
    player.espressoBonus = params.speedBonus;
    return true;
  },

  /** Käseglocke: blockt alle Treffer. */
  kaeseglocke(_system, player, params) {
    player.shieldLeft = params.duration;
    return true;
  },

  /** Flummi-Treter: Riesensprung in Zielrichtung. */
  flummitreter(system, player, params) {
    const g = system.sim.bal.player.gravity;
    const up = Math.sqrt(2 * g * params.height);
    const airtime = (2 * up) / g;
    const forward = params.distance / airtime;
    player.launch(Math.sin(player.aimYaw) * forward, up, Math.cos(player.aimYaw) * forward);
    return true;
  },

  /** Suchdackel: zielsuchende Rakete auf den nächsten Gegner. */
  suchdackel(system, player, params) {
    system.spawnRocket(player, params);
    return true;
  },

  /** Korkenknaller: ein Schuss, trifft sofort. Zielhilfe: der Gegner mit der kleinsten Abweichung im Kegel. */
  korkenknaller(system, player, params) {
    const sim = system.sim;
    const { from, dir, reach, target, blocked } = system.aimShot(player, params);
    system.shootMines(from, dir, reach, player.id);
    let hit = false;
    if (target && !blocked) {
      const result = sim.hitPlayer(target, {
        by: player.id,
        cause: 'korkenknaller',
        kind: 'hitscan',
        stun: params.stun,
        knockback: params.knockback,
        dirX: dir.x,
        dirZ: dir.z,
      });
      hit = result !== 'dodged';
    }
    sim.emit({
      type: 'tracer',
      playerId: player.id,
      from,
      to: { x: from.x + dir.x * reach, y: from.y + dir.y * reach, z: from.z + dir.z * reach },
      hit,
    });
    return true;
  },

  /** Tröööte: Wer im Kegel gerade auflädt, verzieht seinen Schlag. */
  troeoete(system, player, params) {
    const sim = system.sim;
    const victims: PlayerId[] = [];
    for (const other of system.inCone(player, params.range, params.coneDeg)) {
      if (other.shieldLeft > 0 || other.riding) continue; // unter der Käseglocke hört man nichts
      const yawError = (sim.rng() * 2 - 1) * params.errorYawDeg * DEG2RAD;
      const powerMul = 1 + (sim.rng() * 2 - 1) * params.errorPower;
      if (other.startle(yawError, powerMul)) victims.push(other.id);
    }
    sim.emit({ type: 'horn', playerId: player.id, pos: { ...player.pos }, yaw: player.aimYaw, victims });
    return true;
  },

  /** Caddy-Karre: Cart vor sich abstellen und gleich ans Steuer. */
  caddykarre(system, player) {
    if (player.riding || !player.grounded) return false;
    return system.sim.carts.spawn(player) !== null;
  },

  /** Maulwurfshügel: Mine hinter sich eingraben (3 Stück). */
  maulwurfshuegel(system, player) {
    return system.placeMine(player);
  },

  /** Himmelspost: Luftschlag auf einen Punkt der Karte, mit Vorwarnung. */
  himmelspost(system, player, params, target) {
    const pos = system.mapTarget(player, params, target);
    const strike = { id: system.newId(), ownerId: player.id, pos, left: params.warning };
    system.strikes.push(strike);
    system.sim.emit({ type: 'strike', action: 'warn', id: strike.id, pos: { ...pos }, radius: params.radius, playerId: player.id });
    return true;
  },

  /** Donnerbüchse: Schrot im Kegel, Deckung zählt. Rückstoss nach hinten oben. */
  donnerbuechse(system, player, params) {
    const sim = system.sim;
    const sin = Math.sin(player.aimYaw);
    const cos = Math.cos(player.aimYaw);
    for (const other of system.inCone(player, params.range, params.coneDeg, true)) {
      sim.hitPlayer(other, { by: player.id, cause: 'donnerbuechse', kind: 'projectile', stun: params.stun, knockback: params.knockback, dirX: other.pos.x - player.pos.x, dirZ: other.pos.z - player.pos.z });
    }
    const from = { x: player.pos.x, y: player.pos.y + CHEST, z: player.pos.z };
    system.shootMines(from, { x: sin, y: 0, z: cos }, params.range, player.id);
    for (const ball of sim.balls) {
      const dx = ball.pos.x - player.pos.x;
      const dz = ball.pos.z - player.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > params.range * 0.6 || d < 0.2 || Math.abs(angleDiff(player.aimYaw, Math.atan2(dx, dz))) > (params.coneDeg * DEG2RAD) / 2) continue;
      ball.push((dx / d) * 6, 2, (dz / d) * 6);
    }
    sim.emit({ type: 'blastCone', playerId: player.id, pos: { ...from }, yaw: player.aimYaw, range: params.range, coneDeg: params.coneDeg });
    if (!player.riding) {
      const yaw = player.yaw;
      player.launch(-sin * params.recoil * 0.55, params.recoil * 0.4, -cos * params.recoil * 0.55);
      player.yaw = yaw;
    }
    return true;
  },

  /** Düsen-Driver: der nächste Schlag fliegt viel weiter, streut aber. */
  duesendriver(_system, player, params) {
    if (player.superShot) return false;
    player.superShot = { powerMul: params.powerMul, spreadDeg: params.spreadDeg };
    return true;
  },

  /** Frostbeule: im Bogen werfen, friert alles im Umkreis ein. */
  frostbeule(system, player, params) {
    system.throwFrost(player, params);
    return true;
  },

  /** XXL-Brezel: riesig, schneller, schubst alle weg. */
  xxlbrezel(_system, player, params) {
    player.giantLeft = params.duration;
    player.giantBonus = params.speedBonus;
    player.giantSize = params.scale;
    return true;
  },

  /** Paparazzo: Blitz im Kegel – wer hinschaut, sieht ein paar Sekunden nur Weiss. */
  paparazzo(system, player, params) {
    const victims: PlayerId[] = [];
    for (const other of system.inCone(player, params.range, params.coneDeg, true)) {
      if (other.shieldLeft > 0) continue;
      other.blindLeft = Math.max(other.blindLeft, params.blind);
      victims.push(other.id);
    }
    system.sim.emit({ type: 'flash', playerId: player.id, pos: { ...player.pos }, yaw: player.aimYaw, victims });
    return true;
  },

  /** Nebelkerze: unsichtbar, Items finden einen nicht mehr. Endet beim Schlag oder Angriff. */
  nebelkerze(_system, player, params) {
    player.invisibleLeft = params.duration;
    return true;
  },

  /** Adlerauge: Präzisionsschuss über sehr weite Distanz, schleudert das Ziel weit weg. */
  adlerauge(system, player, params) {
    const sim = system.sim;
    const { from, dir, reach, target, blocked } = system.aimShot(player, params);
    system.shootMines(from, dir, reach, player.id);
    let hit = false;
    if (target && !blocked) {
      const result = sim.hitPlayer(target, { by: player.id, cause: 'adlerauge', kind: 'hitscan', stun: params.stun, knockback: params.knockback, dirX: dir.x, dirZ: dir.z });
      if (result === 'stunned') target.vel.y = Math.max(target.vel.y, params.lift);
      hit = result !== 'dodged';
    }
    sim.emit({ type: 'tracer', playerId: player.id, from, to: { x: from.x + dir.x * reach, y: from.y + dir.y * reach, z: from.z + dir.z * reach }, hit });
    return true;
  },

  /** Miesepeter-Wolke: setzt eine Gewitterwolke, die Gegnern folgt. */
  miesepeterwolke(system, player, params, target) {
    const at = system.mapTarget(player, params, target);
    system.clouds.push({ id: system.newId(), ownerId: player.id, pos: { x: at.x, y: at.y + 9, z: at.z }, left: params.duration, nextBolt: params.interval });
    return true;
  },
};
