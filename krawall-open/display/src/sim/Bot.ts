// Bot: läuft zum eigenen Ball und schlägt grob Richtung Loch. Er liefert pro Simulationsschritt
// denselben PlayerIntent wie Handy und Tastatur – die Simulation kennt keinen Unterschied.
//
// Laufen: Wegsuche über das NavGrid (um Wasser herum, über Stege).
// Schlagen: Der Bot probiert Richtungen, Winkelstufen und Kräfte mit einer vereinfachten Flugbahn durch,
// würfelt die aussichtsreichen mit seiner eigenen Streuung durch und nimmt den Schlag, der im Durchschnitt
// am nächsten am Loch liegen bleibt. Die Streuung ist einstellbar (balancing.bots) – so bleiben Bots schlagbar.

import { DEG2RAD, ITEMS_BY_ID, angleDiff, clamp } from '@krawall/shared';
import type { SurfaceType, Vec2, Vec3 } from '@krawall/shared';
import type { NavGrid } from './NavGrid';
import type { PlayerSim } from './PlayerSim';
import { shotVelocity } from './shot';
import type { SimWorld } from './SimWorld';
import { idleIntent } from './types';
import type { PlayerIntent } from './types';

export interface ShotPlan {
  yaw: number;
  angleIndex: number;
  power: number;
}

export interface Prediction {
  ok: boolean;
  holed: boolean;
  x: number;
  z: number;
  surface: SurfaceType;
}

/** Abweichungen von der Richtung zum Loch, die der Bot durchprobiert (rad). */
const YAW_OFFSETS = [0, 0.1, -0.1, 0.2, -0.2, 0.35, -0.35, 0.55, -0.55, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6];
const POWERS = [0.1, 0.16, 0.22, 0.3, 0.38, 0.46, 0.54, 0.62, 0.7, 0.78, 0.86, 0.93, 1];
/** Zuschlag in Metern, wenn der Ball auf diesem Untergrund liegen bleibt. */
const REST_PENALTY: Partial<Record<SurfaceType, number>> = { sand: 8, rough: 3, wood: 4 };
/** Zuschlag in Metern je nach Abstand der Ruhelage zum Wasser (Index = Abstand in Metern, siehe NavGrid.hazard). */
const HAZARD_PENALTY = [20, 14, 9, 6, 4, 2, 1, 0, 0, 0];
/** So viele Fehlschläge würfelt der Bot pro Kandidat durch. */
const SAMPLES = 10;
/** Ein Ball im Wasser kostet den ganzen Fortschritt und zusätzlich so viele Meter (Zeit für den Reset). */
const FAIL_COST = 40;
/** Drehgeschwindigkeit beim Zielen (rad/s). */
const TURN_RATE = 3.5;
/** So lange ohne einen Meter näher ans Ziel gilt der Bot als festgefahren (s). */
const NO_PROGRESS_TIME = 15;
const FAIL: Prediction = { ok: false, holed: false, x: 0, z: 0, surface: 'water' };

export class BotBrain {
  private path: Vec2[] | null = null;
  private pathIndex = 0;
  private pathGoalX = 0;
  private pathGoalZ = 0;
  private repathLeft = 0;
  private plan: ShotPlan | null = null;
  private thinkLeft = 0;
  private pressed = false;
  private stuckFor = 0;
  /** Fortschritt zum Ziel: kleinster bisheriger Abstand und wie lange er sich nicht verbessert hat. */
  private bestDist = Infinity;
  private noProgressFor = 0;
  private lastX: number;
  private lastZ: number;
  /** Bedenkzeit bis zum nächsten Item-Einsatz. */
  private itemWait = 2;
  /** Item, für das der Bot erst zielen muss: Slot, Richtung und wie genau es sein muss. */
  /**
   * Item, das erst gezielt wird: zur Richtung drehen, dann antippen. Mit `scope` (Adlerauge) wird gehalten:
   * Fadenkreuz aufs Ziel führen, laden lassen, loslassen – oder nach `left` s aufgeben.
   */
  private itemAim: { slot: number; yaw: number; tolerance: number; scope?: { targetId: string; left: number } } | null = null;
  /** Gegner, der gerade in Schlägerreichweite steht, und ob der Bot ihn angreift (einmal pro Begegnung gewürfelt). */
  private nearId: string | null = null;
  private willSwing = false;
  /** Bälle, die in diesem Loch schon im Wasser gelandet sind – jeder macht den Bot etwas vorsichtiger. */
  private fails = 0;
  private ballWasGone = false;

  constructor(
    private readonly sim: SimWorld,
    private readonly nav: NavGrid,
    private readonly player: PlayerSim,
    private readonly rng: () => number,
  ) {
    this.lastX = player.pos.x;
    this.lastZ = player.pos.z;
  }

  /** Intent für einen Simulationsschritt. */
  step(dt: number): PlayerIntent {
    const player = this.player;
    const ball = player.ball;
    const intent = idleIntent(this.plan ? this.plan.angleIndex : player.angleIndex);
    const gone = ball.phase === 'respawning';
    if (gone && !this.ballWasGone) this.fails++;
    this.ballWasGone = gone;

    if (player.mode !== 'normal' || ball.phase === 'respawning' || ball.phase === 'holed') {
      // Eingelocht, im Reset, im Hechtsprung: nichts tun und danach neu planen.
      this.plan = null;
      this.path = null;
      this.stuckFor = 0;
      this.bestDist = Infinity;
      this.noProgressFor = 0;
      return intent;
    }
    this.fight(dt, intent);
    // Kurz nach dem eigenen Schlag dem Ball nachsehen.
    if (player.sinceShot < 0.9) return intent;

    if (!player.inShotRange || ball.phase !== 'resting') {
      this.plan = null;
      this.walkTo(ball.pos, intent, dt);
      // Unterwegs ist die Zielrichtung frei: für Items, die gezielt werden müssen.
      if (this.itemAim?.scope) this.aimScope(dt, intent);
      else if (this.itemAim) {
        const aim = this.itemAim;
        const off = angleDiff(player.aimYaw, aim.yaw);
        intent.aimDelta = clamp(off, -TURN_RATE * dt, TURN_RATE * dt);
        if (Math.abs(off) < aim.tolerance) {
          intent.itemSlot = aim.slot;
          intent.useItem = true;
          this.itemAim = null;
        }
      }
      return intent;
    }
    this.itemAim = null;

    // Am ruhenden Ball: Schlag planen, zielen, aufladen, loslassen.
    this.stuckFor = 0;
    this.bestDist = Infinity;
    this.noProgressFor = 0;
    if (!this.plan) {
      this.plan = this.planShot();
      const [from, to] = this.sim.bal.bots.thinkTime;
      this.thinkLeft = from + (to - from) * this.rng();
      this.pressed = false;
      intent.angleIndex = this.plan.angleIndex;
    }
    const diff = angleDiff(player.aimYaw, this.plan.yaw);
    intent.aimDelta = clamp(diff, -TURN_RATE * dt, TURN_RATE * dt);
    this.thinkLeft -= dt;
    if (Math.abs(diff) < 0.01 && this.thinkLeft <= 0) {
      if (player.charge === null) {
        // Aufladen beginnt nur mit einem neuen Tastendruck: drücken, und falls es nicht anfängt, neu drücken.
        this.pressed = !this.pressed;
        intent.shotHeld = this.pressed;
      } else {
        intent.shotHeld = player.charge < this.plan.power;
      }
    }
    return intent;
  }

  // ───────────────────────── Items und Nahkampf ─────────────────────────

  /** Zielfernrohr halten, das Fadenkreuz aufs Ziel führen und nach dem Laden abdrücken. */
  private aimScope(dt: number, intent: PlayerIntent): void {
    const { sim, player } = this;
    const aim = this.itemAim;
    const scope = aim?.scope;
    if (!aim || !scope) return;
    const target = sim.getPlayer(scope.targetId);
    scope.left -= dt;
    if (!target || !sim.items.canTarget(target, player.id) || scope.left <= 0) {
      // Aufgeben: loslassen ohne Schuss (zu früh losgelassen kostet nichts).
      this.itemAim = null;
      return;
    }
    intent.itemSlot = aim.slot;
    intent.aimItem = true;
    const ray = sim.items.scopeRay(player);
    const dx = target.pos.x - ray.from.x;
    const dz = target.pos.z - ray.from.z;
    const yaw = Math.atan2(dx, dz);
    const pitch = Math.atan2(target.pos.y + 1.1 - ray.from.y, Math.hypot(dx, dz));
    const yawOff = angleDiff(player.aimYaw, yaw);
    // Im Zielfernrohr dreht alles feiner – also kräftiger nachführen.
    intent.aimDelta = clamp(yawOff * 6 * dt, -TURN_RATE * dt, TURN_RATE * dt) / Math.max(0.1, sim.items.scopeSensitivity(player));
    intent.aimPitch = clamp((pitch - player.aimPitch) * 6 * dt, -1 * dt, 1 * dt) / Math.max(0.1, sim.items.scopeSensitivity(player));
    const charge = ITEMS_BY_ID.get('adlerauge')?.params.charge ?? 0.8;
    if (player.scoped && player.itemAimTime >= charge + 0.1 && ray.target === target) {
      intent.aimItem = false;
      intent.useItem = true;
      this.itemAim = null;
    }
  }

  /**
   * Bots sind keine Schläger, aber auch keine Opfer: Kommt ihnen jemand in die Quere, schlagen sie manchmal zu,
   * und ihre Items setzen sie ein, wenn es gerade passt – mit etwas Bedenkzeit.
   */
  private fight(dt: number, intent: PlayerIntent): void {
    const { sim, player } = this;
    const bots = sim.bal.bots;

    // Nahkampf: einmal pro Begegnung würfeln.
    const near = sim.items.nearestOpponent(player, sim.bal.melee.range * 0.85);
    if (!near) {
      this.nearId = null;
      this.willSwing = false;
    } else if (near.id !== this.nearId) {
      this.nearId = near.id;
      this.willSwing = near.shieldLeft <= 0 && this.rng() < bots.meleeChance;
    }
    if (this.willSwing && player.meleeCooldown <= 0 && sim.meleeEnabled) {
      intent.melee = true;
      this.willSwing = false;
    }

    // Käseglocke sofort, wenn ein Suchdackel kommt.
    const shield = player.items.findIndex((item) => item?.id === 'kaeseglocke');
    if (player.locked && shield >= 0 && player.shieldLeft <= 0) {
      intent.itemSlot = shield;
      intent.useItem = true;
      return;
    }

    this.itemWait -= dt;
    if (this.itemWait > 0 || this.itemAim) return;
    const [from, to] = bots.itemDelay;
    this.itemWait = from + (to - from) * this.rng();
    const bearing = (other: { pos: { x: number; z: number } }) => Math.atan2(other.pos.x - player.pos.x, other.pos.z - player.pos.z);
    const toBall = Math.hypot(player.ball.pos.x - player.pos.x, player.ball.pos.z - player.pos.z);
    const walking = !player.inShotRange;

    for (let slot = 0; slot < player.items.length; slot++) {
      const item = player.items[slot];
      const params = item ? ITEMS_BY_ID.get(item.id)?.params : undefined;
      if (!item || !params) continue;
      switch (item.id) {
        case 'espresso':
          if (walking && toBall > 20 && player.espressoLeft <= 0) {
            intent.itemSlot = slot;
            intent.useItem = true;
            return;
          }
          break;
        case 'suchdackel':
          if (sim.items.nearestOpponent(player, params.lockRange * 0.8)) {
            intent.itemSlot = slot;
            intent.useItem = true;
            return;
          }
          break;
        case 'korkenknaller': {
          const target = sim.items.nearestOpponent(player, params.range * 0.75);
          if (walking && target) {
            this.itemAim = { slot, yaw: bearing(target), tolerance: params.assistDeg * DEG2RAD * 0.5 };
            return;
          }
          break;
        }
        case 'bauchklatscher': {
          // Hineinspringen, wenn zwei Gegner nah beieinander stehen – oder einer in Reichweite ist.
          if (!player.grounded) break;
          const target = sim.items.nearestOpponent(player, params.distance);
          if (!target) break;
          const d = Math.hypot(target.pos.x - player.pos.x, target.pos.z - player.pos.z);
          if (d < params.minDistance * 0.8) break;
          if (this.nav.isWalkable(target.pos.x, target.pos.z) && this.nav.hazardAt(target.pos.x, target.pos.z) >= 3) {
            intent.itemSlot = slot;
            intent.useItem = true; // Antippen zielt auf den nächsten Gegner
            return;
          }
          break;
        }
        case 'knallrohr': {
          const target = sim.items.nearestOpponent(player, params.range * 0.5);
          if (walking && target) {
            this.itemAim = { slot, yaw: bearing(target), tolerance: params.assistDeg * DEG2RAD * 0.5 };
            return;
          }
          break;
        }
        case 'caddykarre':
          // Bots fahren nicht: Slot freimachen.
          intent.itemSlot = slot;
          intent.dropItem = true;
          return;
        case 'duesendriver':
          // Feuerschläger: vor dem Schlag oder wenn ein Gegner in Schlagweite steht.
          if (!player.superShot && (toBall < 8 || sim.items.nearestOpponent(player, 3) !== null)) {
            intent.itemSlot = slot;
            intent.useItem = true;
            return;
          }
          break;
        case 'xxlbrezel':
        case 'nebelkerze':
          if (walking && sim.items.nearestOpponent(player, 15)) {
            intent.itemSlot = slot;
            intent.useItem = true;
            return;
          }
          break;
        case 'himmelspost':
        case 'miesepeterwolke':
          // Ohne Zielpunkt trifft es den nächsten sichtbaren Gegner.
          if (sim.items.nearestOpponent(player, params.range * 0.6)) {
            intent.itemSlot = slot;
            intent.useItem = true;
            return;
          }
          break;
        case 'donnerbuechse':
        case 'paparazzo': {
          const target = sim.items.nearestOpponent(player, params.range * 0.7);
          if (walking && target) {
            this.itemAim = { slot, yaw: bearing(target), tolerance: 0.15 };
            return;
          }
          break;
        }
        case 'adlerauge': {
          const target = sim.items.nearestOpponent(player, 70);
          if (walking && target) {
            this.itemAim = { slot, yaw: bearing(target), tolerance: 0, scope: { targetId: target.id, left: 3.5 } };
            return;
          }
          break;
        }
        default:
          break;
      }
    }
  }

  // ───────────────────────── Laufen ─────────────────────────

  private walkTo(target: Vec3, intent: PlayerIntent, dt: number): void {
    const { player, nav, sim } = this;
    const pos = player.pos;
    this.repathLeft -= dt;
    if (!this.path || this.repathLeft <= 0 || Math.hypot(target.x - this.pathGoalX, target.z - this.pathGoalZ) > 1.5) {
      if (Math.hypot(target.x - this.pathGoalX, target.z - this.pathGoalZ) > 1.5) {
        this.bestDist = Infinity;
        this.noProgressFor = 0;
      }
      this.path = nav.findPath(pos.x, pos.z, target.x, target.z);
      this.pathIndex = 0;
      this.pathGoalX = target.x;
      this.pathGoalZ = target.z;
      this.repathLeft = sim.bal.bots.repathInterval * (0.8 + 0.4 * this.rng());
    }

    let tx = target.x;
    let tz = target.z;
    const path = this.path;
    if (path && path.length > 0) {
      // Den weitesten Wegpunkt ansteuern, zu dem freie Bahn ist – das glättet den Zickzack des Rasters.
      const last = path.length - 1;
      let index = Math.min(this.pathIndex, last);
      for (let k = Math.min(last, this.pathIndex + 10); k > index; k--) {
        if (nav.lineClear(pos.x, pos.z, path[k].x, path[k].z)) {
          index = k;
          break;
        }
      }
      while (index < last && Math.hypot(path[index].x - pos.x, path[index].z - pos.z) < 0.7) index++;
      this.pathIndex = index;
      tx = path[index].x;
      tz = path[index].z;
    }

    const dx = tx - pos.x;
    const dz = tz - pos.z;
    const length = Math.hypot(dx, dz);
    if (length > 0.05) {
      // Laufrichtung in Stick-Koordinaten: relativ zur Zielrichtung (vorwärts = (sin, cos), rechts = (-cos, sin)).
      const sin = Math.sin(player.aimYaw);
      const cos = Math.cos(player.aimYaw);
      const wx = dx / length;
      const wz = dz / length;
      // Kurz vor dem Ball langsamer, damit der Bot nicht darüber hinausläuft.
      const near = Math.hypot(target.x - pos.x, target.z - pos.z) < 3 ? 0.6 : 1;
      intent.moveX = (-cos * wx + sin * wz) * near;
      intent.moveY = (sin * wx + cos * wz) * near;
    }

    // Hängt der Bot fest? Erst springen und neu suchen, zuletzt zurück zum Checkpoint.
    const moved = Math.hypot(pos.x - this.lastX, pos.z - this.lastZ);
    this.lastX = pos.x;
    this.lastZ = pos.z;
    this.stuckFor = moved < dt * 1.2 ? this.stuckFor + dt : Math.max(0, this.stuckFor - dt * 2);
    const bots = sim.bal.bots;
    // Pendelt der Bot (z. B. am Lavarand hin und her), bewegt er sich zwar, kommt aber nicht näher.
    const dist = Math.hypot(target.x - pos.x, target.z - pos.z);
    if (dist < this.bestDist - 1) {
      this.bestDist = dist;
      this.noProgressFor = 0;
    } else this.noProgressFor += dt;
    if (this.stuckFor > bots.giveUpTime || this.noProgressFor > NO_PROGRESS_TIME) {
      this.stuckFor = 0;
      this.noProgressFor = 0;
      this.bestDist = Infinity;
      this.path = null;
      sim.onHazard(player.id, 'manual', 'ball');
    } else if (this.stuckFor > bots.stuckTime && player.grounded && this.rng() < dt * 1.5) {
      intent.jump = true;
      this.path = null;
    }
  }

  // ───────────────────────── Schlagen ─────────────────────────

  /**
   * Schlag wählen. Für jeden Kandidaten (Richtung, Winkelstufe, Kraft) wird vorhergesagt, wo der Ball liegen
   * bleibt. Jeden würfelt der Bot dann mit seiner eigenen Streuung mehrmals durch und nimmt
   * den mit dem besten Durchschnitt – ein Ball im Wasser zählt dabei als verlorener Fortschritt. So wagt ein
   * genauer Bot den Schlag über den See, ein ungenauer spielt aussen herum.
   */
  private planShot(): ShotPlan {
    const { sim, player } = this;
    const ball = player.ball;
    const hole = sim.holePos;
    const toHole = Math.atan2(hole.x - ball.pos.x, hole.z - ball.pos.z);
    const bots = sim.bal.bots;
    const angles = sim.bal.shot.angles;

    // 1) Idealfall für jeden Kandidaten
    const candidates: { yaw: number; offset: number; angleIndex: number; power: number; score: number }[] = [];
    for (const offset of YAW_OFFSETS) {
      for (let angleIndex = 0; angleIndex < angles.length; angleIndex++) {
        for (const power of POWERS) {
          const result = this.predict(ball.pos, angleIndex, power, toHole + offset);
          if (!result.ok) continue;
          candidates.push({ yaw: toHole + offset, offset, angleIndex, power, score: this.rate(result, offset) });
        }
      }
    }

    // Die im Idealfall besten zuerst: Wer danach kommt, scheidet meist nach wenigen Würfen aus.
    candidates.sort((a, b) => a.score - b.score);

    // 2) Mit der eigenen Streuung durchwürfeln – dieselben Abweichungen für alle Kandidaten.
    // Nach jedem Ball im Wasser rechnet der Bot mit etwas mehr Streuung, als er wirklich hat.
    const inflate = 1 + 0.2 * Math.min(this.fails, 4);
    const draws: [number, number][] = [];
    for (let k = 0; k < SAMPLES; k++) draws.push([this.gauss() * inflate, this.gauss() * inflate]);
    const failScore = Math.hypot(hole.x - ball.pos.x, hole.z - ball.pos.z) + FAIL_COST;
    let best: ShotPlan | null = null;
    let bestTotal = Infinity;
    for (const c of candidates) {
      const putt = angles[c.angleIndex].deg === 0;
      const yawError = (putt ? bots.puttErrorDeg : bots.aimErrorDeg) * DEG2RAD;
      const powerError = putt ? bots.puttPowerError : bots.powerError;
      let total = 0;
      for (const [dp, dy] of draws) {
        // Wie beim echten Schlag: mehr als 100 % gibt es nicht – wer mit voller Kraft plant, kann nur zu kurz bleiben.
        const power = clamp(c.power * (1 + dp * powerError), sim.bal.shot.minPower, 1);
        const result = this.predict(ball.pos, c.angleIndex, power, c.yaw + dy * yawError);
        total += result.ok ? this.rate(result, c.offset) : failScore;
        if (total >= bestTotal) break; // kann nicht mehr gewinnen
      }
      if (total < bestTotal) {
        bestTotal = total;
        best = { yaw: c.yaw, angleIndex: c.angleIndex, power: c.power };
      }
    }
    // Kein sicherer Schlag gefunden: vorsichtig flach Richtung Loch.
    const plan = best ?? { yaw: toHole, angleIndex: 1, power: 0.3 };

    // Die tatsächliche Streuung dieses Schlags: Putts genauer als lange Schläge.
    const putt = angles[plan.angleIndex].deg === 0;
    plan.yaw += this.gauss() * (putt ? bots.puttErrorDeg : bots.aimErrorDeg) * DEG2RAD;
    plan.power = clamp(plan.power * (1 + this.gauss() * (putt ? bots.puttPowerError : bots.powerError)), sim.bal.shot.minPower, 1);
    if (this.trace) this.trace({ from: { ...ball.pos }, plan: { ...plan }, expected: this.predict(ball.pos, plan.angleIndex, plan.power, plan.yaw) });
    return plan;
  }

  /** Nur zum Untersuchen (botprobe): bekommt jeden geplanten Schlag samt Vorhersage für genau diesen Schlag. */
  trace: ((info: { from: Vec3; plan: ShotPlan; expected: Prediction }) => void) | null = null;

  /** Wie gut ist eine Ruhelage? Meter bis zum Loch plus Zuschläge – kleiner ist besser. */
  private rate(result: Prediction, offset: number): number {
    if (result.holed) return -10;
    const hole = this.sim.holePos;
    let score = Math.hypot(hole.x - result.x, hole.z - result.z);
    score += REST_PENALTY[result.surface] ?? 0;
    // Am Ufer liegen bleiben ist riskant (der Hang rollt den Ball ins Wasser);
    // wo der Bot nicht hinlaufen kann, will er den Ball gar nicht haben.
    score += HAZARD_PENALTY[this.nav.hazardAt(result.x, result.z)];
    if (!this.nav.isWalkable(result.x, result.z)) score += 15;
    return score + Math.abs(offset) * 1.5;
  }

  /** Ungefähr normalverteilte Zahl (Mittel 0, Streuung 1), begrenzt auf ±2. */
  private gauss(): number {
    return clamp((this.rng() + this.rng() + this.rng() - 1.5) * 2, -2, 2);
  }

  private surfaceAt(x: number, z: number): SurfaceType {
    const terrain = this.sim.terrain;
    // Liegt fester Boden deutlich über dem Terrain, ist es ein Steg oder Fels.
    if (this.nav.heightAt(x, z) > terrain.heightAt(x, z) + 0.25) return 'wood';
    return terrain.surfaceAt(x, z);
  }

  /**
   * Vereinfachte Vorhersage, wo ein Schlag liegen bleibt: Flug mit Schwerkraft, Aufsetzen und Weiterspringen
   * wie in BallSim (mit der Neigung des Bodens), danach Ausrollen mit Rollwiderstand je Untergrund und
   * Hangabtrieb – am Ufer zieht der Hang den Ball ins Wasser. Ohne Wind und Drall.
   */
  private predict(start: Vec3, angleIndex: number, power: number, yaw: number): Prediction {
    const { sim, nav } = this;
    const bal = sim.bal;
    const terrain = sim.terrain;
    const g = bal.world.gravity;
    const radius = bal.ball.radius;
    const hole = sim.holePos;
    const water = sim.hole.waterLevel;
    // Abgrund (Schlucht, Gletscherspalte): Unter dieser Höhe ist der Ball verloren.
    const abyss = sim.hole.killY + 2;
    const v = shotVelocity(bal, angleIndex, power, yaw);
    let x = start.x;
    let y = start.y;
    let z = start.z;
    let vx = v.x;
    let vy = v.y;
    let vz = v.z;

    // Flug und Sprünge
    const dt = 0.04;
    for (let hop = 0; hop < 6 && vy > 0.01; hop++) {
      let landed = false;
      for (let i = 0; i < 300; i++) {
        x += vx * dt;
        z += vz * dt;
        vy -= g * dt;
        y += vy * dt;
        if (!terrain.inBounds(x, z, 1.5)) return FAIL;
        const ground = nav.heightAt(x, z);
        // Taucht der Ball über dem See unter die Wasseroberfläche, ist er weg – nicht erst am Seegrund.
        if (water !== null && ground < water && y < water) return FAIL;
        if (ground < abyss && y < abyss) return FAIL;
        if (y <= ground + radius && vy < 0) {
          y = ground + radius;
          landed = true;
          break;
        }
      }
      if (!landed) return FAIL;
      const surface = this.surfaceAt(x, z);
      if (surface === 'water') return FAIL;
      const surf = bal.surfaces[surface];
      // Aufsetzen an der Bodennormale: Auf einem Hang springt der Ball hangabwärts weg.
      const [gx, gz] = this.slopeAt(x, z);
      const inv = 1 / Math.hypot(gx, 1, gz);
      const nx = -gx * inv;
      const ny = inv;
      const nz = -gz * inv;
      const vn = vx * nx + vy * ny + vz * nz;
      if (-vn < bal.ball.bounceMinSpeed) {
        vy = 0;
        break;
      }
      const speed = Math.hypot(vx, vy, vz);
      const keep = surf.impactKeep * (1 - bal.ball.steepImpactLoss * (-vn / speed));
      let out = -vn * surf.bounce;
      if (out < bal.ball.minBounceOut) out = 0;
      vx = (vx - vn * nx) * keep + nx * out;
      vy = (vy - vn * ny) * keep + ny * out;
      vz = (vz - vn * nz) * keep + nz * out;
    }

    // Ausrollen: Rollwiderstand gegen die Bewegung, Hangabtrieb hangabwärts.
    const step = 0.05;
    let surface = this.surfaceAt(x, z);
    for (let i = 0; i < 500; i++) {
      if (surface === 'water') return FAIL;
      const surf = bal.surfaces[surface];
      const speed = Math.hypot(vx, vz);
      const [gx, gz] = this.slopeAt(x, z);
      const pull = g * Math.hypot(gx, gz);
      // Liegt der Ball (fast) still und der Hang ist zu flach, um ihn wieder anzuschieben, bleibt er liegen.
      if (speed < bal.ball.restSpeed && pull <= surf.rollDecel) break;
      if (Math.hypot(hole.x - x, hole.z - z) < bal.hole.radius * 0.8 && speed < bal.hole.captureSpeed) {
        return { ok: true, holed: true, x: hole.x, z: hole.z, surface: 'green' };
      }
      let ax = -g * gx;
      let az = -g * gz;
      if (speed > 1e-3) {
        // Der Rollwiderstand bremst höchstens bis zum Stillstand, er kehrt die Richtung nicht um.
        const decel = Math.min(surf.rollDecel + surf.rollDrag * speed, speed / step + pull);
        ax -= (decel * vx) / speed;
        az -= (decel * vz) / speed;
      }
      vx += ax * step;
      vz += az * step;
      const nxp = x + vx * step;
      const nzp = z + vz * step;
      if (!terrain.inBounds(nxp, nzp, 1.5)) return FAIL;
      if (nav.heightAt(nxp, nzp) - nav.heightAt(x, z) > 0.6) break; // Wand oder Fels: Ball bleibt davor liegen
      if (nav.heightAt(nxp, nzp) < abyss) return FAIL; // rollt in die Schlucht
      x = nxp;
      z = nzp;
      surface = this.surfaceAt(x, z);
    }
    if (surface === 'water') return FAIL;
    return { ok: true, holed: false, x, z, surface };
  }

  /** Gefälle des Bodens an (x, z) in m pro m: [in X, in Z]. Auf Stegen und Felsen gilt der Boden als eben. */
  private slopeAt(x: number, z: number): [number, number] {
    const terrain = this.sim.terrain;
    if (this.nav.heightAt(x, z) > terrain.heightAt(x, z) + 0.25) return [0, 0];
    return [terrain.heightAt(x + 0.5, z) - terrain.heightAt(x - 0.5, z), terrain.heightAt(x, z + 0.5) - terrain.heightAt(x, z - 0.5)];
  }
}
