// Item-System: Koffer an den Spawnpunkten des Lochs, Inventar, Zufallsvergabe mit Rubber-Banding
// und die Wirkung der Items. Alle Zahlen kommen aus items.json (params) und balancing.json (items).
//
// Erste Ausbaustufe (Meilenstein 5): Suchdackel, Flummi-Treter, Korkenknaller, Käseglocke, Tröööte,
// Doppelter Espresso. Die übrigen Items aus items.json folgen mit Meilenstein 6.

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

type Handler = (system: ItemSystem, player: PlayerSim, params: Record<string, number>) => boolean;

/**
 * Was das gewählte Item gerade bewirken würde – für die Vorschau, solange die Item-Taste/-Karte gehalten wird.
 * line = Schuss bis `reach` · cone = Kegel · lock = sucht das Ziel selbst (Reichweite `range`)
 * jump = Landepunkt nach `range` m · self = wirkt auf einen selbst.
 */
export interface ItemPreview {
  itemId: string;
  shape: 'line' | 'cone' | 'lock' | 'jump' | 'self';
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
  /** Ids der Items, die in diesem Loch aus Koffern kommen. Leer = keine Koffer. */
  enabled: string[];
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
          crate.respawnLeft = sim.bal.items.respawnTime;
          sim.emit({ type: 'pickup', playerId: player.id, itemId, pos: { ...crate.pos } });
          break;
        }
      }
    }
    this.stepRockets(dt);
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
  use(player: PlayerSim): boolean {
    const item = player.items[player.selected];
    if (!item) return false;
    const def = ITEMS_BY_ID.get(item.id);
    const handler = HANDLERS[item.id];
    if (!def || !handler || !handler(this, player, def.params)) return false;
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
    const base = { itemId: def.id, range: 0, coneDeg: 0, reach: 0, yaw: player.aimYaw, targets: [] as PlayerId[] };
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
      case 'flummitreter':
        return { ...base, shape: 'jump', range: params.distance, reach: params.distance };
      default:
        if (def.use === 'self') return { ...base, shape: 'self' };
        // Noch nicht umgesetzte Items: Reichweite in Blickrichtung, soweit bekannt.
        if (params.coneDeg) return { ...base, shape: 'cone', range: params.range ?? 10, reach: params.range ?? 10, coneDeg: params.coneDeg };
        return { ...base, shape: 'line', range: params.range ?? 10, reach: params.range ?? 10 };
    }
  }

  /** Alle treffbaren Gegner im Kegel vor dem Spieler. */
  inCone(player: PlayerSim, range: number, coneDeg: number): PlayerSim[] {
    const half = (coneDeg * DEG2RAD) / 2;
    return this.sim.players.filter((other) => {
      if (other === player || !other.targetable) return false;
      const dx = other.pos.x - player.pos.x;
      const dz = other.pos.z - player.pos.z;
      if (Math.hypot(dx, dz) > range) return false;
      return Math.abs(angleDiff(player.aimYaw, Math.atan2(dx, dz))) <= half;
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
      if (other === player || !other.targetable) continue;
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
      if (other === player || !other.targetable) continue;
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
      if (target && target.targetable) {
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
      if (other.shieldLeft > 0) continue; // unter der Käseglocke hört man nichts
      const yawError = (sim.rng() * 2 - 1) * params.errorYawDeg * DEG2RAD;
      const powerMul = 1 + (sim.rng() * 2 - 1) * params.errorPower;
      if (other.startle(yawError, powerMul)) victims.push(other.id);
    }
    sim.emit({ type: 'horn', playerId: player.id, pos: { ...player.pos }, yaw: player.aimYaw, victims });
    return true;
  },
};
