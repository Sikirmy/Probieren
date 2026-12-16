// Item-System: schwebende Boxen (einzeln und in Reihen) des Lochs, Inventar, Zufallsvergabe mit Rubber-Banding
// und die Wirkung der Items. Alle Zahlen kommen aus items.json (params) und balancing.json (items).
//
// Wirkungen stehen unten in HANDLERS, Objekte mit eigener Lebenszeit (Dackel, Luftschläge, Wolken)
// laufen in step().

import { DEG2RAD, ITEMS, ITEMS_BY_ID, angleDiff, clamp, itemBoxPositions } from '@krawall/shared';
import type { ItemDef, PlayerId, Vec3 } from '@krawall/shared';
import type { PlayerSim } from './PlayerSim';
import { koLevel, type SimWorld } from './SimWorld';

/** Schwebende Item-Box. */
export interface Crate {
  index: number;
  pos: Vec3;
  /** Sekunden bis zum Wiedererscheinen; 0 = schwebt bereit. */
  respawnLeft: number;
  /** Teil einer Reihe quer über den Weg (sonst eine einzelne Box an einer riskanten Stelle). */
  row: boolean;
}

/** So hoch schweben die Boxen über dem Boden (Mitte), und so nah muss man durchlaufen. */
export const CRATE_HOVER = 1.2;

/** Suchdackel oder Knallrohr-Rakete im Flug. */
export interface Rocket {
  id: number;
  /** dackel = zielsuchend, folgt dem Gelände; rakete = geradeaus, explodiert beim Aufprall. */
  kind: 'dackel' | 'rakete';
  ownerId: PlayerId;
  /** Erfasstes Ziel oder null (fliegt geradeaus). */
  targetId: PlayerId | null;
  pos: Vec3;
  /** Flugrichtung (Einheitsvektor). */
  dir: Vec3;
  age: number;
  /** Wer dem Dackel schon ausgewichen ist – den lässt er in Ruhe. */
  dodgedBy: PlayerId[];
  /** Knallrohr: fliegt flach übers Gelände (sonst gerade, z. B. beim Raketensprung nach unten). */
  hug?: boolean;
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

/** Wohin ein Item geht – für Vorschau und Einsatz gleich berechnet. */
export interface ItemAim {
  /** Richtung (rad). Beim Antippen zum Gegner gedreht, beim Zielen die Blickrichtung. */
  yaw: number;
  /** Gegner, auf den die Zielhilfe zeigt bzw. den der Suchdackel erfasst. */
  target: PlayerSim | null;
  /** Zielpunkt am Boden: Mitte des Zielkreises bzw. Landepunkt des Sprungs. */
  at: Vec3 | null;
  /** Angetippt (Zielhilfe) statt gezielt. */
  assist: boolean;
}

/** Laserstrahl eines Zielfernrohrs: von der Schulter bis zum ersten Hindernis bzw. Gegner. */
export interface Laser {
  playerId: PlayerId;
  from: Vec3;
  to: Vec3;
  /** Wen das Fadenkreuz gerade trifft. */
  targetId: PlayerId | null;
  /** Ladung 0..1 (1 = Schuss bereit). */
  charge: number;
}

type Handler = (system: ItemSystem, player: PlayerSim, params: Record<string, number>, aim: ItemAim) => boolean;

/**
 * Was das gewählte Item gerade bewirken würde – für die Vorschau, solange die Item-Taste/-Karte gehalten wird.
 * line = Schuss bis `reach` · cone = Kegel · lock = sucht das Ziel selbst (Reichweite `range`)
 * arc = Sprungbogen bis `at` · place = wird vor die Füsse gelegt · area = Zielkreis (`radius` um `at`)
 * scope = Zielfernrohr (Laser, siehe `lasers`) · self = wirkt auf einen selbst.
 */
export interface ItemPreview {
  itemId: string;
  shape: 'line' | 'cone' | 'lock' | 'arc' | 'place' | 'area' | 'scope' | 'self';
  /** Wirkungsradius (area), sonst 0. */
  radius: number;
  /** Zielpunkt (area) bzw. Landepunkt (arc), sonst null. */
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
/** Zielfernrohr: Augenhöhe und Versatz nach rechts (über die Schulter). Die Kamera sitzt genau dort. */
export const SCOPE_EYE = 1.55;
export const SCOPE_SHOULDER = 0.42;

export class ItemSystem {
  readonly crates: Crate[];
  readonly rockets: Rocket[] = [];
  readonly strikes: Strike[] = [];
  readonly clouds: Cloud[] = [];
  /** Laser aller, die gerade durchs Zielfernrohr schauen. */
  readonly lasers: Laser[] = [];
  private nextEntityId = 1;
  /** Wann sich zwei Spieler (Riese -> Opfer) zuletzt geschubst haben. */
  private readonly shoveCooldown = new Map<string, number>();
  /** Ids der Items, die in diesem Loch aus Boxen kommen. Leer = keine Boxen. */
  enabled: string[];
  /** Lobby-Option (Eigene Regeln): Respawn der Boxen in s; null = Wert aus dem Balancing. */
  respawnTime: number | null = null;
  private nextRocketId = 1;

  constructor(readonly sim: SimWorld) {
    this.enabled = ITEMS.filter((item) => HANDLERS[item.id] !== undefined).map((item) => item.id);
    this.crates = itemBoxPositions(sim.hole).map((spot, index) => ({
      index,
      pos: { x: spot.x, y: sim.groundY(spot.x, spot.z) + CRATE_HOVER, z: spot.z },
      respawnLeft: 0,
      row: spot.row,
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
        // Einsammeln durch Durchlaufen – wer zuerst da ist, einen Slot frei hat und nicht schon am Drehen ist.
        // Die Box platzt, dann dreht ein kurzes Roulette, bis das Item feststeht.
        for (const player of sim.players) {
          if (player.mode !== 'normal' && player.mode !== 'dive' && player.mode !== 'driving' && player.mode !== 'passenger') continue;
          if (player.roulette || !player.items.includes(null)) continue;
          if (Math.hypot(player.pos.x - crate.pos.x, player.pos.z - crate.pos.z) > radius) continue;
          const mid = player.pos.y + 0.9 * player.giantScale;
          if (Math.abs(mid - crate.pos.y) > 1.6 + player.giantScale * 0.5) continue;
          const itemId = this.roll(player);
          if (!itemId) continue;
          player.roulette = { left: sim.bal.items.rouletteTime, itemId, slot: player.items.indexOf(null) };
          crate.respawnLeft = this.respawnTime ?? sim.bal.items.respawnTime;
          sim.emit({ type: 'crateBreak', playerId: player.id, index: crate.index, pos: { ...crate.pos } });
          break;
        }
      }
    }
    this.stepRoulettes(dt);
    this.stepLasers();
    this.stepRockets(dt);
    this.stepStrikes(dt);
    this.stepClouds(dt);
    this.stepGiants(dt);
  }

  /** Roulette zu Ende: Das Item kommt in den freigehaltenen Slot (oder den nächsten freien). */
  private stepRoulettes(dt: number): void {
    for (const player of this.sim.players) {
      const spin = player.roulette;
      if (!spin) continue;
      spin.left -= dt;
      if (spin.left > 0) continue;
      player.roulette = null;
      const slot = player.items[spin.slot] === null ? spin.slot : player.items.indexOf(null);
      if (slot < 0) continue;
      const params = ITEMS_BY_ID.get(spin.itemId)?.params ?? {};
      player.items[slot] = { id: spin.itemId, charges: params.charges ?? params.shots ?? params.count ?? 1 };
      // War der gewählte Slot leer, ist jetzt das neue Item gewählt.
      if (player.items[player.selected] === null) player.selected = slot;
      this.sim.emit({ type: 'pickup', playerId: player.id, itemId: spin.itemId, pos: { ...player.pos } });
    }
  }

  /** Neue, eindeutige Id für Objekte (Luftschläge, Wolken, ...). */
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
   * Zufälliges Item für einen Spieler: Jedes Item hat sein eigenes Gewicht (items.json). Rubber-Banding: Wer
   * weiter vom Loch entfernt ist als die anderen, bekommt seltene und epische Items häufiger, wer vorn liegt,
   * eher gewöhnliche (die Gewichte je Seltenheit aus dem Balancing skalieren die Items dieser Seltenheit).
   */
  roll(player: PlayerSim): string | null {
    const sim = this.sim;
    const pool = this.enabled.map((id) => ITEMS_BY_ID.get(id)).filter((item): item is ItemDef => item !== undefined);
    if (pool.length === 0) return null;
    const base = sim.bal.items.tierWeights;
    const weights = { ...base };
    const behind = this.behindFactor(player);
    const band = sim.bal.items.rubberBand;
    weights.rare += band.rareBonus * behind;
    weights.epic = (weights.epic + band.epicBonus * behind) * (band.leaderEpicMul + (1 - band.leaderEpicMul) * behind);
    weights.common += band.leaderCommonBonus * (1 - behind);
    const chance = pool.map((item) => Math.max(0, item.weight ?? 5) * (weights[item.tier] / base[item.tier]));
    let pick = sim.rng() * chance.reduce((sum, w) => sum + w, 0);
    for (let i = 0; i < pool.length; i++) {
      pick -= chance[i];
      if (pick < 0) return pool[i].id;
    }
    return pool[pool.length - 1].id;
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

  /**
   * Item-Taste/-Karte losgelassen. `tap` = nur angetippt: sofort einsetzen, mit Zielhilfe auf den nächsten Gegner
   * vor einem. Ausnahme Adlerauge: Es feuert nur, wenn das Zielfernrohr lange genug im Anschlag war – sonst
   * bricht es ab, und die Munition bleibt.
   */
  release(player: PlayerSim, tap: boolean): boolean {
    const item = player.items[player.selected];
    const def = item ? ITEMS_BY_ID.get(item.id) : undefined;
    if (!def) return false;
    if (def.use === 'scope' && (tap || player.itemAimTime < def.params.charge)) {
      this.sim.emit({ type: 'scopeCancel', playerId: player.id });
      return false;
    }
    return this.use(player, tap);
  }

  /** Gewähltes Item einsetzen. Liefert false, wenn der Slot leer ist oder das Item gerade nicht geht. */
  use(player: PlayerSim, assist = true): boolean {
    const item = player.items[player.selected];
    if (!item) return false;
    const def = ITEMS_BY_ID.get(item.id);
    const handler = HANDLERS[item.id];
    if (!def || !handler) return false;
    const aim = this.aimFor(player, def, assist);
    if (!handler(this, player, def.params, aim)) return false;
    // Wer angreift, dreht sich zum Ziel.
    if (def.category === 'angriff' && !player.riding) player.yaw = aim.yaw;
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

  /** Vorschau für das gewählte Item des Spielers (so, wie es beim Loslassen ginge) oder null (Slot leer). */
  preview(player: PlayerSim): ItemPreview | null {
    const slot = player.items[player.selected];
    const def = slot ? ITEMS_BY_ID.get(slot.id) : undefined;
    if (!def) return null;
    const params = def.params;
    const aim = this.aimFor(player, def, false);
    const base = { itemId: def.id, range: 0, coneDeg: 0, reach: 0, yaw: aim.yaw, targets: [] as PlayerId[], radius: 0, at: null as Vec3 | null };
    switch (def.id) {
      case 'korkenknaller': {
        const shot = this.aimShot(player, params, aim.yaw);
        return { ...base, shape: 'line', range: params.range, reach: shot.reach, targets: shot.target && !shot.blocked ? [shot.target.id] : [] };
      }
      case 'suchdackel':
        return { ...base, shape: 'lock', range: params.lockRange, reach: params.lockRange, targets: aim.target ? [aim.target.id] : [] };
      case 'adlerauge': {
        const ray = this.scopeRay(player);
        return { ...base, shape: 'scope', range: params.range, reach: ray.dist, targets: ray.target ? [ray.target.id] : [] };
      }
      case 'bauchklatscher': {
        const at = aim.at as Vec3;
        const targets = this.sim.players.filter((o) => o !== player && this.canTarget(o, player.id) && Math.hypot(o.pos.x - at.x, o.pos.z - at.z) <= params.radius);
        return { ...base, shape: 'arc', range: params.distance, reach: params.distance, radius: params.radius, at, targets: targets.map((p) => p.id) };
      }
      case 'knallrohr': {
        const shot = this.aimShot(player, params, aim.yaw);
        return { ...base, shape: 'line', range: params.range, reach: shot.reach, radius: params.radius, targets: shot.target && !shot.blocked ? [shot.target.id] : [] };
      }
      case 'donnerbuechse':
      case 'paparazzo': {
        const victims = this.inCone(player, params.range, params.coneDeg, true, aim.yaw);
        return { ...base, shape: 'cone', range: params.range, reach: params.range, coneDeg: params.coneDeg, targets: victims.map((p) => p.id) };
      }
      case 'himmelspost':
      case 'miesepeterwolke': {
        const at = aim.at as Vec3;
        const radius = params.radius;
        const targets = this.sim.players.filter((o) => o !== player && this.canTarget(o, player.id) && Math.hypot(o.pos.x - at.x, o.pos.z - at.z) <= radius);
        return { ...base, shape: 'area', range: params.range, reach: params.range, radius, at, targets: targets.map((p) => p.id) };
      }
      case 'caddykarre':
        return { ...base, shape: 'place', range: params.spawnDistance ?? 1, reach: params.spawnDistance ?? 1 };
      default:
        return { ...base, shape: 'self' };
    }
  }

  /**
   * Wohin das Item geht. Angetippt (`assist`): zum nächsten Gegner vor einem (höchstens `tapAssistDeg` – vom Item
   * oder aus dem Balancing – neben der Blickrichtung und in Reichweite), sonst geradeaus. Gezielt: genau in Blickrichtung; Zielkreis und Sprung so
   * weit, wie beim Zielen eingestellt.
   */
  aimFor(player: PlayerSim, def: ItemDef, assist: boolean): ItemAim {
    const params = def.params;
    const bal = this.sim.bal.items;
    let yaw = player.aimYaw;
    let target: PlayerSim | null = null;
    const reach = def.id === 'suchdackel' ? params.lockRange : def.id === 'bauchklatscher' ? params.distance : (params.range ?? 0);
    if (assist && def.combat && reach > 0 && def.use !== 'scope') {
      // Ein Item kann eine eigene, engere Antipp-Hilfe haben (z. B. der Korkenknaller).
      target = this.frontOpponent(player, reach, params.tapAssistDeg ?? bal.tapAssistDeg, 'nearest');
      // Der Suchdackel findet sein Ziel selbst: vor einem niemand, dann der nächste ringsum.
      if (!target && def.id === 'suchdackel') target = this.nearestOpponent(player, reach);
    } else if (def.id === 'suchdackel') {
      // Gezielt: der Gegner, der am genauesten in Blickrichtung steht.
      target = this.frontOpponent(player, reach, 45, 'angle');
    }
    if (target && def.id !== 'suchdackel') yaw = Math.atan2(target.pos.x - player.pos.x, target.pos.z - player.pos.z);
    let at: Vec3 | null = null;
    if (def.use === 'area') {
      if (target) {
        at = this.clampTarget(player, target.pos.x, target.pos.z, params.range);
      } else {
        const f = assist ? bal.aimDistDefault : player.itemDist;
        const min = params.minDistance ?? 5;
        const d = min + (params.range - min) * f * f;
        at = this.clampTarget(player, player.pos.x + Math.sin(yaw) * d, player.pos.z + Math.cos(yaw) * d, params.range);
      }
    } else if (def.id === 'bauchklatscher') {
      const min = params.minDistance ?? params.distance;
      let d = assist ? params.distance : min + (params.distance - min) * player.itemDist;
      // Angetippt mit Gegner in Reichweite: genau auf ihn.
      if (target) d = clamp(Math.hypot(target.pos.x - player.pos.x, target.pos.z - player.pos.z), min, params.distance);
      const x = player.pos.x + Math.sin(yaw) * d;
      const z = player.pos.z + Math.cos(yaw) * d;
      at = { x, y: this.sim.groundY(x, z), z };
    }
    return { yaw, target, at, assist };
  }

  /**
   * Gegner vor dem Spieler: höchstens `maxDeg` neben der Blickrichtung und `range` m weit. `nearest` = der
   * nächste, `angle` = der mit der kleinsten Abweichung.
   */
  frontOpponent(player: PlayerSim, range: number, maxDeg: number, by: 'nearest' | 'angle'): PlayerSim | null {
    let best: PlayerSim | null = null;
    let bestScore = Infinity;
    for (const other of this.sim.players) {
      if (other === player || !this.canTarget(other, player.id)) continue;
      const dx = other.pos.x - player.pos.x;
      const dz = other.pos.z - player.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > range || d < 0.1) continue;
      const angle = Math.abs(angleDiff(player.aimYaw, Math.atan2(dx, dz)));
      if (angle > maxDeg * DEG2RAD) continue;
      const score = by === 'nearest' ? d : angle;
      if (score < bestScore) {
        bestScore = score;
        best = other;
      }
    }
    return best;
  }

  /** Zielpunkt innerhalb der Reichweite und im Feld, auf dem Boden. */
  private clampTarget(player: PlayerSim, x: number, z: number, range: number): Vec3 {
    const dx = x - player.pos.x;
    const dz = z - player.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > range) {
      x = player.pos.x + (dx / d) * range;
      z = player.pos.z + (dz / d) * range;
    }
    const t = this.sim.terrain;
    x = Math.max(t.minX + 1, Math.min(t.maxX - 1, x));
    z = Math.max(t.minZ + 1, Math.min(t.maxZ - 1, z));
    return { x, y: this.sim.groundY(x, z), z };
  }

  /** Kann ein Item diesen Spieler gerade anvisieren? (treffbar, nicht unsichtbar, nicht gerade ausgeknockt) */
  canTarget(other: PlayerSim, by?: PlayerId | null): boolean {
    return other.targetable && !other.hidden && other.mode !== 'stunned' && !this.sim.allies(by, other.id);
  }

  /**
   * Explosion: schleudert alle im Umkreis vom Zentrum weg (Deckung zählt nicht) und schubst Bälle weg.
   * Liefert die Getroffenen.
   */
  blast(pos: Vec3, radius: number, ko: number, by: PlayerId | null, cause: string, exclude?: ReadonlySet<PlayerId>): PlayerId[] {
    const sim = this.sim;
    const victims: PlayerId[] = [];
    for (const player of sim.players) {
      if (!player.targetable || exclude?.has(player.id)) continue;
      const dx = player.pos.x - pos.x;
      const dz = player.pos.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > radius || Math.abs(player.pos.y - pos.y) > radius) continue;
      const result = sim.hitPlayer(player, { by, cause, kind: 'blast', ko: koLevel(ko), dirX: d > 0.1 ? dx : 1, dirZ: d > 0.1 ? dz : 0 });
      if (result === 'knocked') victims.push(player.id);
    }
    for (const ball of sim.balls) {
      if (ball.phase !== 'resting' && ball.phase !== 'moving') continue;
      const dx = ball.pos.x - pos.x;
      const dz = ball.pos.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > radius || d < 1e-3) continue;
      const v = 6 * (1 - d / radius);
      ball.push((dx / d) * v, v * 0.5, (dz / d) * v);
    }
    return victims;
  }

  /** Alle treffbaren Gegner im Kegel vor dem Spieler (Richtung `yaw`). */
  inCone(player: PlayerSim, range: number, coneDeg: number, cover = false, yaw = player.aimYaw): PlayerSim[] {
    const half = (coneDeg * DEG2RAD) / 2;
    return this.sim.players.filter((other) => {
      if (other === player || !this.canTarget(other, player.id)) return false;
      const dx = other.pos.x - player.pos.x;
      const dz = other.pos.z - player.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > range) return false;
      if (Math.abs(angleDiff(yaw, Math.atan2(dx, dz))) > half) return false;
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
  aimShot(player: PlayerSim, params: Record<string, number>, yaw = player.aimYaw): { from: Vec3; dir: Vec3; reach: number; target: PlayerSim | null; blocked: boolean } {
    const from = { x: player.pos.x, y: player.pos.y + CHEST, z: player.pos.z };
    let target: PlayerSim | null = null;
    let bestAngle = params.assistDeg * DEG2RAD;
    for (const other of this.sim.players) {
      if (other === player || !this.canTarget(other, player.id)) continue;
      const dx = other.pos.x - player.pos.x;
      const dz = other.pos.z - player.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > params.range || dist < 0.1) continue;
      const angle = Math.abs(angleDiff(yaw, Math.atan2(dx, dz)));
      if (angle <= bestAngle) {
        bestAngle = angle;
        target = other;
      }
    }
    let dir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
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

  // ───────────────────────── Adlerauge (Zielfernrohr) ─────────────────────────

  /**
   * Strahl durchs Fadenkreuz: von der Schulter in Blick- und Neigungsrichtung. Trifft den ersten Gegner vor dem
   * ersten Hindernis (Wand, Baum, Gelände) – genau dort, wo das Fadenkreuz steht, ohne Einrasten.
   */
  scopeRay(player: PlayerSim): { from: Vec3; dir: Vec3; dist: number; target: PlayerSim | null } {
    const params = ITEMS_BY_ID.get('adlerauge')?.params ?? { range: 150, hitRadius: 0.6 };
    const yaw = player.aimYaw;
    const pitch = player.aimPitch;
    const scale = player.giantScale;
    const from = {
      x: player.pos.x - Math.cos(yaw) * SCOPE_SHOULDER * scale,
      y: player.pos.y + SCOPE_EYE * scale,
      z: player.pos.z + Math.sin(yaw) * SCOPE_SHOULDER * scale,
    };
    const dir = { x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) };
    let dist = this.sim.rayStatic(from, dir, params.range) ?? params.range;
    let target: PlayerSim | null = null;
    for (const other of this.sim.players) {
      if (other === player || !this.canTarget(other, player.id)) continue;
      const t = rayCapsule(from, dir, other.pos, 0.15 * other.giantScale, 1.75 * other.giantScale, params.hitRadius * other.giantScale);
      if (t !== null && t < dist) {
        dist = t;
        target = other;
      }
    }
    return { from, dir, dist, target };
  }

  /**
   * Neigung, mit der das Zielfernrohr angelegt wird: entlang der Steigung des Geländes voraus (auf flachem Boden
   * waagrecht, in Augenhöhe) – nicht auf einen Gegner.
   */
  restPitch(player: PlayerSim): number {
    const d = 30;
    const x = player.pos.x + Math.sin(player.aimYaw) * d;
    const z = player.pos.z + Math.cos(player.aimYaw) * d;
    const rise = this.sim.groundY(x, z) - this.sim.groundY(player.pos.x, player.pos.z);
    return Math.max(-0.6, Math.min(0.45, Math.atan2(rise, d)));
  }

  /** Zielfernrohr: feine Drehung, nahe an einem Gegner noch feiner (das Fadenkreuz bremst, rastet aber nicht ein). */
  scopeSensitivity(player: PlayerSim): number {
    const params = ITEMS_BY_ID.get('adlerauge')?.params;
    if (!params) return 1;
    const ray = this.scopeRay(player);
    for (const other of this.sim.players) {
      if (other === player || !this.canTarget(other, player.id)) continue;
      const cx = other.pos.x - ray.from.x;
      const cy = other.pos.y + CHEST - ray.from.y;
      const cz = other.pos.z - ray.from.z;
      const along = cx * ray.dir.x + cy * ray.dir.y + cz * ray.dir.z;
      if (along <= 0 || along > params.range) continue;
      const miss = Math.hypot(cx - ray.dir.x * along, cy - ray.dir.y * along, cz - ray.dir.z * along);
      if (miss < 1.8 * other.giantScale) return params.sensitivity * params.friction;
    }
    return params.sensitivity;
  }

  /** Laser aller Zielfernrohre neu bestimmen; wer im Strahl steht (oder knapp daneben), wird gewarnt. */
  private stepLasers(): void {
    this.lasers.length = 0;
    for (const player of this.sim.players) player.lasered = false;
    const params = ITEMS_BY_ID.get('adlerauge')?.params;
    if (!params) return;
    for (const player of this.sim.players) {
      if (!player.scoped) continue;
      const ray = this.scopeRay(player);
      const to = { x: ray.from.x + ray.dir.x * ray.dist, y: ray.from.y + ray.dir.y * ray.dist, z: ray.from.z + ray.dir.z * ray.dist };
      this.lasers.push({ playerId: player.id, from: ray.from, to, targetId: ray.target?.id ?? null, charge: Math.min(1, player.itemAimTime / params.charge) });
      for (const other of this.sim.players) {
        if (other === player || this.sim.allies(player.id, other.id)) continue;
        if (other === ray.target) {
          other.lasered = true;
          continue;
        }
        const t = rayCapsule(ray.from, ray.dir, other.pos, 0, 2, 2.2);
        if (t !== null && t < ray.dist + 2) other.lasered = true;
      }
    }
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

  spawnRocket(owner: PlayerSim, target: PlayerSim | null, yaw: number): void {
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    this.rockets.push({
      id: this.nextRocketId++,
      kind: 'dackel',
      ownerId: owner.id,
      targetId: target ? target.id : null,
      pos: { x: owner.pos.x + sin, y: owner.pos.y + CHEST, z: owner.pos.z + cos },
      dir: { x: sin, y: 0, z: cos },
      age: 0,
      dodgedBy: [],
    });
    if (target) this.sim.emit({ type: 'lockOn', playerId: target.id, by: owner.id });
  }

  /** Bauchklatscher schlägt auf: alle Gegner im Umkreis fliegen weit weg, Bälle hüpfen. */
  slamImpact(player: PlayerSim): void {
    const params = ITEMS_BY_ID.get('bauchklatscher')?.params;
    player.cancelSlam();
    if (!params) return;
    const pos = { x: player.pos.x, y: player.pos.y + 0.3, z: player.pos.z };
    const victims = this.blast(pos, params.radius, params.ko, player.id, 'bauchklatscher', new Set([player.id]));
    // Der Klatscher selbst: kurz plattgedrückt, dann wieder auf den Füssen.
    player.vel.x *= 0.2;
    player.vel.z *= 0.2;
    this.sim.emit({ type: 'slam', action: 'impact', playerId: player.id, pos, radius: params.radius, victims });
  }

  /** Knallrohr: Rakete von der Schulter, geradeaus in Richtung `yaw` und Neigung `pitch`. */
  spawnBlastRocket(owner: PlayerSim, yaw: number, pitch: number, target: PlayerSim | null = null, hug = true): Vec3 {
    const cp = Math.cos(pitch);
    const dir = { x: Math.sin(yaw) * cp, y: Math.sin(pitch), z: Math.cos(yaw) * cp };
    const pos = { x: owner.pos.x + dir.x * 0.8, y: owner.pos.y + 1.2 + dir.y * 0.8, z: owner.pos.z + dir.z * 0.8 };
    this.rockets.push({ id: this.nextRocketId++, kind: 'rakete', ownerId: owner.id, targetId: target?.id ?? null, pos, dir, age: 0, dodgedBy: [], hug });
    return pos;
  }

  /** Explosion einer Knallrohr-Rakete: Volltreffer weiter, Umkreis normal, der Schütze selbst macht einen Raketensprung. */
  private explodeRocket(rocket: Rocket, direct: PlayerSim | null): void {
    const sim = this.sim;
    const params = ITEMS_BY_ID.get('knallrohr')?.params;
    if (!params) return;
    const pos = rocket.pos;
    const victims: PlayerId[] = [];
    if (direct) {
      const result = sim.hitPlayer(direct, { by: rocket.ownerId, cause: 'knallrohr', kind: 'projectile', ko: koLevel(params.directKo), dirX: rocket.dir.x, dirZ: rocket.dir.z });
      if (result === 'knocked') victims.push(direct.id);
    }
    const exclude = new Set<PlayerId>([rocket.ownerId]);
    if (direct) exclude.add(direct.id);
    victims.push(...this.blast(pos, params.radius, params.ko, rocket.ownerId, 'knallrohr', exclude));
    // Raketensprung: Der Schütze wird nur geschubst, nicht ausgeknockt.
    const owner = sim.getPlayer(rocket.ownerId);
    if (owner && owner.mode === 'normal' && !owner.riding) {
      const dx = owner.pos.x - pos.x;
      const dz = owner.pos.z - pos.z;
      const d = Math.hypot(dx, dz, owner.pos.y + 0.5 - pos.y);
      if (d < params.radius) {
        const f = 1 - d / params.radius;
        const flat = Math.hypot(dx, dz) || 1;
        owner.launch((dx / flat) * params.selfBoost * 0.5 * f, params.selfBoost * (0.4 + 0.6 * f), (dz / flat) * params.selfBoost * 0.5 * f);
      }
    }
    sim.emit({ type: 'explosion', pos: { ...pos }, radius: params.radius, playerId: rocket.ownerId, victims });
  }

  private stepRockets(dt: number): void {
    const sim = this.sim;
    const params = ITEMS_BY_ID.get('suchdackel')?.params;
    for (const player of sim.players) player.locked = false;
    if (!params) return;
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const rocket = this.rockets[i];
      rocket.age += dt;
      if (rocket.kind === 'rakete') {
        if (this.stepBlastRocket(rocket, dt)) this.rockets.splice(i, 1);
        continue;
      }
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
            ko: koLevel(params.ko),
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

  /**
   * Knallrohr-Rakete lenken: auf ihr Ziel zu (begrenzte Drehrate) oder – ohne Ziel – sucht sie sich einen Gegner
   * knapp vor ihr. Die Höhe folgt dem Gelände (Brusthöhe), so fliegt sie weder in den Himmel noch in den Hang.
   */
  private steerBlastRocket(rocket: Rocket, params: Record<string, number>, dt: number): void {
    const sim = this.sim;
    let target = rocket.targetId !== null ? sim.getPlayer(rocket.targetId) : undefined;
    if (target && (!this.canTarget(target, rocket.ownerId) || rocket.dodgedBy.includes(target.id))) target = undefined;
    const yawNow = Math.atan2(rocket.dir.x, rocket.dir.z);
    if (!target && rocket.age > 0.1) {
      // Unterwegs einfangen: der nächste Gegner in einem schmalen Kegel vor der Rakete.
      let best = params.seekRange ?? 20;
      for (const other of sim.players) {
        if (other.id === rocket.ownerId || !this.canTarget(other, rocket.ownerId) || rocket.dodgedBy.includes(other.id)) continue;
        const dx = other.pos.x - rocket.pos.x;
        const dz = other.pos.z - rocket.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < best && Math.abs(angleDiff(yawNow, Math.atan2(dx, dz))) < ((params.seekDeg ?? 22) * DEG2RAD) / 2) {
          best = d;
          target = other;
        }
      }
      if (target) rocket.targetId = target.id;
    }
    let yaw = yawNow;
    let wantY: number;
    if (target) {
      const want = Math.atan2(target.pos.x - rocket.pos.x, target.pos.z - rocket.pos.z);
      const turn = (params.homing ?? 1.6) * dt;
      yaw += clamp(angleDiff(yawNow, want), -turn, turn);
      wantY = target.pos.y + CHEST;
    } else {
      // Über Kuppen hinweg: etwas voraus schauen.
      const ax = rocket.pos.x + rocket.dir.x * 4;
      const az = rocket.pos.z + rocket.dir.z * 4;
      wantY = Math.max(sim.terrain.heightAt(rocket.pos.x, rocket.pos.z), sim.terrain.heightAt(ax, az)) + 1.2;
      const water = sim.hole.waterLevel;
      if (water !== null) wantY = Math.max(wantY, water + 1.2);
    }
    const climb = clamp((wantY - rocket.pos.y) / 3, -0.45, 0.45);
    const flat = Math.sqrt(1 - climb * climb);
    rocket.dir.x = Math.sin(yaw) * flat;
    rocket.dir.y = climb;
    rocket.dir.z = Math.cos(yaw) * flat;
  }

  /** Eine Knallrohr-Rakete einen Schritt weiter. Liefert true, wenn sie explodiert (oder verpufft) ist. */
  private stepBlastRocket(rocket: Rocket, dt: number): boolean {
    const sim = this.sim;
    const params = ITEMS_BY_ID.get('knallrohr')?.params;
    if (!params) return true;
    const step = params.speed * dt;
    if (rocket.hug) this.steerBlastRocket(rocket, params, dt);
    const blocked = sim.rayStatic(rocket.pos, rocket.dir, step + 0.1);
    // Spieler auf dem Weg? (Strecke dieses Schritts gegen den Brustpunkt jedes Spielers)
    let direct: PlayerSim | null = null;
    let best = Infinity;
    // Annäherungszünder: fliegt die Rakete knapp an einem Gegner vorbei, geht sie trotzdem hoch.
    let fuse = Infinity;
    const fuseRadius = params.fuseRadius ?? params.directRadius;
    for (const player of sim.players) {
      if (!player.targetable) continue;
      if (player.id === rocket.ownerId && rocket.age < params.armTime + 0.4) continue;
      if (rocket.dodgedBy.includes(player.id)) continue;
      const cx = player.pos.x - rocket.pos.x;
      const cy = player.pos.y + CHEST - rocket.pos.y;
      const cz = player.pos.z - rocket.pos.z;
      const along = Math.max(0, Math.min(step, cx * rocket.dir.x + cy * rocket.dir.y + cz * rocket.dir.z));
      const d = Math.hypot(cx - rocket.dir.x * along, cy - rocket.dir.y * along, cz - rocket.dir.z * along);
      if (d <= fuseRadius && d > params.directRadius && player.id !== rocket.ownerId && player.iframesLeft <= 0) fuse = Math.min(fuse, along);
      if (d <= params.directRadius && along < best) {
        if (player.iframesLeft > 0) {
          rocket.dodgedBy.push(player.id);
          continue;
        }
        best = along;
        direct = player;
      }
    }
    let travel = step;
    if (direct) travel = best;
    else if (blocked !== null) travel = Math.max(0, blocked - 0.05);
    const fused = !direct && fuse < travel;
    if (fused) travel = fuse;
    rocket.pos.x += rocket.dir.x * travel;
    rocket.pos.y += rocket.dir.y * travel;
    rocket.pos.z += rocket.dir.z * travel;
    const ground = sim.terrain.heightAt(rocket.pos.x, rocket.pos.z);
    const water = sim.hole.waterLevel;
    if (water !== null && rocket.pos.y < water) {
      // Ins Wasser: zischt aus, nur eine Fontäne.
      sim.emit({ type: 'rocketEnd', pos: { ...rocket.pos }, reason: 'expired' });
      return true;
    }
    const hitGround = rocket.pos.y <= ground + 0.05;
    if (hitGround) rocket.pos.y = ground + 0.1;
    if (direct || fused || blocked !== null || hitGround) {
      this.explodeRocket(rocket, direct);
      return true;
    }
    if (rocket.age * params.speed > params.range || !sim.terrain.inBounds(rocket.pos.x, rocket.pos.z, 0)) {
      this.explodeRocket(rocket, null);
      return true;
    }
    return false;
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
      this.blast(strike.pos, params.radius, params.ko, strike.ownerId, 'himmelspost');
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
        sim.hitPlayer(p, { by: cloud.ownerId, cause: 'miesepeterwolke', kind: 'blast', ko: koLevel(params.ko), dirX: dx || 1, dirZ: dz });
      }
    }
  }

  // ───────────────────────── XXL-Brezel ─────────────────────────

  /** Riesen rennen alle um, die sie berühren (Knockout), und kicken Bälle weg. */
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
        // Umgerannt: Der Getroffene fliegt als Ragdoll davon (Stufe `ko`, rund 15 m) – wie bei einem Treffer.
        const result = sim.hitPlayer(other, { by: giant.id, cause: 'xxlbrezel', kind: 'cart', ko: koLevel(params.ko), dirX: nx, dirZ: nz });
        if (result === 'knocked') sim.emit({ type: 'shove', playerId: other.id, by: giant.id, pos: { ...other.pos } });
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

  /**
   * Bauchklatscher: flacher Flug in Zielrichtung, beim Aufprall Schockwelle (slamImpact). Antippen zielt auf den
   * nächsten Gegner vor einem (Landung neben ihm), sonst die eingestellte Weite.
   */
  bauchklatscher(system, player, params, aim) {
    if (player.riding || player.slamPending) return false;
    const sim = system.sim;
    const g = sim.bal.player.gravity;
    const at = aim.at ?? { x: player.pos.x + Math.sin(aim.yaw) * params.distance, y: player.pos.y, z: player.pos.z + Math.cos(aim.yaw) * params.distance };
    // Höhe über dem Ziel, damit auch bergauf ein Bogen bleibt.
    const rise = Math.max(params.height, at.y - player.pos.y + 2.5);
    const up = Math.sqrt(2 * g * rise);
    const fall = Math.sqrt(Math.max(0, (2 * (rise + player.pos.y - at.y)) / g));
    const airtime = up / g + fall;
    const forward = Math.hypot(at.x - player.pos.x, at.z - player.pos.z) / Math.max(0.3, airtime);
    if (player.charge !== null) player.cancelCharge();
    player.launch(Math.sin(aim.yaw) * forward, up, Math.cos(aim.yaw) * forward);
    player.yaw = aim.yaw;
    player.slamPending = true;
    player.slamTime = 0;
    player.slamAt = { x: at.x, y: at.y, z: at.z };
    sim.emit({ type: 'slam', action: 'start', playerId: player.id, pos: { ...player.pos }, radius: params.radius, victims: [] });
    return true;
  },

  /**
   * Knallrohr: Die Rakete fliegt flach übers Gelände in Blickrichtung. Zielhilfe: der Gegner im Hilfskegel
   * (angetippt: der nächste vor einem) – auf ihn lenkt sie im Flug ein. Steil nach unten = Raketensprung.
   */
  knallrohr(system, player, params, aim) {
    const sim = system.sim;
    const down = player.aimingItem && player.aimPitch < (params.jumpPitch ?? -0.35);
    const target = down ? null : (aim.target ?? system.aimShot(player, params, aim.yaw).target);
    const yaw = target ? Math.atan2(target.pos.x - player.pos.x, target.pos.z - player.pos.z) : aim.yaw;
    const from = system.spawnBlastRocket(player, yaw, down ? player.aimPitch * 2.2 : 0, target, !down);
    player.yaw = yaw;
    if (!player.riding && player.grounded) {
      // Kleiner Rückstoss nach hinten.
      player.vel.x -= Math.sin(yaw) * 3;
      player.vel.z -= Math.cos(yaw) * 3;
    }
    sim.emit({ type: 'rocketFire', playerId: player.id, pos: from, yaw });
    return true;
  },

  /** Suchdackel: zielsuchende Rakete auf den nächsten Gegner. */
  suchdackel(system, player, _params, aim) {
    system.spawnRocket(player, aim.target, aim.yaw);
    return true;
  },

  /** Korkenknaller: ein Schuss, trifft sofort. Zielhilfe: der Gegner mit der kleinsten Abweichung im Kegel. */
  korkenknaller(system, player, params, aim) {
    const sim = system.sim;
    const { from, dir, reach, target, blocked } = system.aimShot(player, params, aim.yaw);
    let hit = false;
    if (target && !blocked) {
      const result = sim.hitPlayer(target, {
        by: player.id,
        cause: 'korkenknaller',
        kind: 'hitscan',
        ko: koLevel(params.ko),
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
      itemId: 'korkenknaller',
    });
    return true;
  },

  /** Caddy-Karre: Cart vor sich abstellen und gleich ans Steuer. */
  caddykarre(system, player) {
    if (player.riding || !player.grounded) return false;
    return system.sim.carts.spawn(player) !== null;
  },

  /** Himmelspost: Luftschlag auf einen Punkt der Karte, mit Vorwarnung. */
  himmelspost(system, player, params, aim) {
    const pos = aim.at ?? { ...player.pos };
    const strike = { id: system.newId(), ownerId: player.id, pos, left: params.warning };
    system.strikes.push(strike);
    system.sim.emit({ type: 'strike', action: 'warn', id: strike.id, pos: { ...pos }, radius: params.radius, playerId: player.id });
    return true;
  },

  /**
   * Donnerbüchse: Schrot im breiten Kegel, trifft alle darin (Deckung zählt) – je näher, desto weiter fliegen sie.
   * Der Rückstoss schiebt den Schützen weg; in der Luft ist er ein Sprung-Boost.
   */
  donnerbuechse(system, player, params, aim) {
    const sim = system.sim;
    const yaw = aim.yaw;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    let hits = 0;
    for (const other of system.inCone(player, params.range, params.coneDeg, true, yaw)) {
      const d = Math.hypot(other.pos.x - player.pos.x, other.pos.z - player.pos.z);
      const ko = d < params.range / 3 ? 3 : d < (params.range * 2) / 3 ? 2 : 1;
      const result = sim.hitPlayer(other, { by: player.id, cause: 'donnerbuechse', kind: 'projectile', ko: koLevel(ko), dirX: other.pos.x - player.pos.x, dirZ: other.pos.z - player.pos.z });
      if (result === 'knocked') hits++;
    }
    const from = { x: player.pos.x, y: player.pos.y + CHEST, z: player.pos.z };
    for (const ball of sim.balls) {
      const dx = ball.pos.x - player.pos.x;
      const dz = ball.pos.z - player.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > params.range * 0.6 || d < 0.2 || Math.abs(angleDiff(yaw, Math.atan2(dx, dz))) > (params.coneDeg * DEG2RAD) / 2) continue;
      ball.push((dx / d) * 6, 2, (dz / d) * 6);
    }
    const air = !player.grounded && !player.riding;
    sim.emit({ type: 'blastCone', playerId: player.id, pos: { ...from }, yaw, range: params.range, coneDeg: params.coneDeg, hits, air });
    if (!player.riding) {
      const back = air ? params.recoil * 0.6 : params.recoil;
      const up = air ? Math.max(player.vel.y, 0) + params.airBoost : 3;
      player.launch(-sin * back, up, -cos * back);
      player.yaw = yaw;
    }
    return true;
  },

  /**
   * Feuerschläger: Der Schläger brennt eine Weile (Nahkampf schleudert weiter und reicht weiter), der nächste
   * Schlag wird ein Feuerball (weiter, kein Wind, lenkt aufs Loch, explodiert beim Aufprall).
   */
  duesendriver(_system, player, params) {
    if (player.fireClubLeft > 0 && player.superShot) return false;
    player.fireClubLeft = params.duration;
    player.superShot = { powerMul: params.powerMul, homing: params.homing, radius: params.radius, ko: params.ko };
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
  paparazzo(system, player, params, aim) {
    const victims: PlayerId[] = [];
    for (const other of system.inCone(player, params.range, params.coneDeg, true, aim.yaw)) {
      if (other.shieldLeft > 0) continue;
      other.blindLeft = Math.max(other.blindLeft, params.blind);
      victims.push(other.id);
    }
    system.sim.emit({ type: 'flash', playerId: player.id, pos: { ...player.pos }, yaw: aim.yaw, victims });
    return true;
  },

  /** Nebelkerze: unsichtbar, Items finden einen nicht mehr. Endet beim Schlag oder Angriff. */
  nebelkerze(_system, player, params) {
    player.invisibleLeft = params.duration;
    return true;
  },

  /** Adlerauge: Schuss genau aufs Fadenkreuz (nur nach voller Ladung, siehe release), schleudert das Ziel weit weg. */
  adlerauge(system, player, params) {
    const sim = system.sim;
    const ray = system.scopeRay(player);
    let hit = false;
    if (ray.target) {
      const result = sim.hitPlayer(ray.target, { by: player.id, cause: 'adlerauge', kind: 'hitscan', ko: koLevel(params.ko), dirX: ray.dir.x, dirZ: ray.dir.z });
      hit = result !== 'dodged';
    }
    const to = { x: ray.from.x + ray.dir.x * ray.dist, y: ray.from.y + ray.dir.y * ray.dist, z: ray.from.z + ray.dir.z * ray.dist };
    sim.emit({ type: 'tracer', playerId: player.id, from: ray.from, to, hit, itemId: 'adlerauge' });
    return true;
  },

  /** Miesepeter-Wolke: setzt eine Gewitterwolke, die Gegnern folgt. */
  miesepeterwolke(system, player, params, aim) {
    const at = aim.at ?? { ...player.pos };
    system.clouds.push({ id: system.newId(), ownerId: player.id, pos: { x: at.x, y: at.y + 9, z: at.z }, left: params.duration, nextBolt: params.interval });
    return true;
  },
};

/**
 * Strahl gegen einen senkrechten Zylinder um `pos` (Höhe y0..y1 über den Füssen, Radius r): Abstand entlang des
 * Strahls bis zur engsten Stelle, falls er den Zylinder streift; sonst null.
 */
export function rayCapsule(from: Vec3, dir: Vec3, pos: Vec3, y0: number, y1: number, r: number): number | null {
  const h2 = dir.x * dir.x + dir.z * dir.z;
  if (h2 < 1e-6) return null;
  const t = ((pos.x - from.x) * dir.x + (pos.z - from.z) * dir.z) / h2;
  if (t < 0) return null;
  const px = from.x + dir.x * t;
  const py = from.y + dir.y * t;
  const pz = from.z + dir.z * t;
  const horizontal = Math.hypot(px - pos.x, pz - pos.z);
  const below = pos.y + y0 - py;
  const above = py - (pos.y + y1);
  const vertical = Math.max(0, below, above);
  return Math.hypot(horizontal, vertical) <= r ? t : null;
}
