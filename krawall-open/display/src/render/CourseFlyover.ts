// Kurs-Vorschau vor dem Abschlag: mehrere ruhige Kamerafahrten mit weichen Schnitten, wie im Fernsehen.
//  1. Überblick: hinter dem Abschlag hoch über die ganze Bahn, die Kamera steigt langsam.
//  2. Tiefflug: ein Stück der Bahn entlang, Blick voraus Richtung Fahne.
//  3. Höhepunkt: eine Abkürzung oder ein Hindernis des Lochs (falls vorhanden).
//  4. Fahne: ein langsamer Halbkreis um Fahne und Wahrzeichen.
//  5. Golfer: von vorn auf die Spieler zu, seitlich herum und hinter sie in Spielposition.
// Jede Fahrt wird beim Bauen vorberechnet (gleichmässige Schritte, geglättete Höhe), damit nichts ruckelt.
// Rein grafisch: Die Simulation steht still, bis die Fahrt vorbei ist oder übersprungen wird.

import * as THREE from 'three';
import type { HoleDef } from '@krawall/shared';

/** Höhe des Geländes (und des Wassers) an einer Stelle. */
export type GroundAt = (x: number, z: number) => number;

/** Dauer der Abblende zwischen zwei Fahrten (Sekunden, je Seite). */
const FADE = 0.28;
/** Schwarz am Anfang, damit die ersten (langsamen) Bilder nach dem Laden nicht zu sehen sind. */
const LEAD_IN = 0.35;
/** Stützpunkte je Fahrt. */
const SAMPLES = 160;

const smooth = (t: number) => t * t * (3 - 2 * t);
/** Kein Stillstand an Schnitten: meist gleichmässig, nur leicht ein- und ausschwingend. */
const glide = (t: number) => 0.75 * t + 0.25 * smooth(t);
/** Letzte Fahrt: weich in die Spielposition absetzen. */
const settle = (t: number) => 0.35 * t + 0.65 * (1 - Math.pow(1 - t, 3));

interface ShotDef {
  cam: THREE.Vector3[];
  look: THREE.Vector3[];
  duration: number;
  ease?: (t: number) => number;
  /** Mindestabstand der Kamera über dem Boden. */
  clearance?: number;
}

interface Shot {
  cam: THREE.Vector3[];
  look: THREE.Vector3[];
  duration: number;
  ease: (t: number) => number;
}

/** Punkt bei Bogenlänge s auf einem Polygonzug. */
function along(points: THREE.Vector3[], s: number): THREE.Vector3 {
  let rest = Math.max(0, s);
  for (let i = 1; i < points.length; i++) {
    const seg = points[i].distanceTo(points[i - 1]);
    if (rest <= seg || i === points.length - 1) return points[i - 1].clone().lerp(points[i], seg > 0 ? Math.min(1, rest / seg) : 0);
    rest -= seg;
  }
  return points[points.length - 1].clone();
}

function polyLength(points: THREE.Vector3[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += points[i].distanceTo(points[i - 1]);
  return length;
}

/** Gauss-artige Glättung einer Zahlenreihe (Ränder bleiben stehen). */
function blur(values: number[], radius: number): number[] {
  const out = values.slice();
  for (let i = 0; i < values.length; i++) {
    let sum = 0;
    let weight = 0;
    for (let k = -radius; k <= radius; k++) {
      const j = Math.min(values.length - 1, Math.max(0, i + k));
      const w = 1 - Math.abs(k) / (radius + 1);
      sum += values[j] * w;
      weight += w;
    }
    out[i] = sum / weight;
  }
  return out;
}

export class CourseFlyover {
  readonly camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.5, 2000);
  /** Die Golfer haben der Kamera schon zugewinkt. */
  waved = false;
  /** Gesamtdauer in Sekunden. */
  readonly duration: number;
  /** Punkt, um den die Schattenkarte liegen soll (am Boden, wo die Kamera hinschaut). */
  readonly focus = new THREE.Vector3();
  private time = -LEAD_IN;
  private readonly shots: Shot[] = [];
  private readonly ground: GroundAt;
  private readonly lookTarget = new THREE.Vector3();

  constructor(hole: HoleDef, ground: GroundAt) {
    this.ground = ground;
    for (const def of this.plan(hole)) this.shots.push(this.bake(def));
    this.duration = this.shots.reduce((sum, shot) => sum + shot.duration, 0);
    this.apply();
  }

  /** 0..1 */
  get progress(): number {
    return Math.min(1, Math.max(0, this.time / this.duration));
  }

  get done(): boolean {
    return this.time >= this.duration;
  }

  /** Abdunkeln (0 = klar, 1 = schwarz): am Anfang und kurz um jeden Schnitt. */
  get fade(): number {
    if (this.time < 0) return 1;
    let start = 0;
    let fade = Math.max(0, 1 - this.time / FADE);
    for (let i = 0; i < this.shots.length - 1; i++) {
      start += this.shots[i].duration;
      fade = Math.max(fade, 1 - Math.abs(this.time - start) / FADE);
    }
    return smooth(Math.max(0, Math.min(1, fade)));
  }

  update(dt: number): void {
    // Ein Hänger (z. B. Shader beim ersten Bild) lässt die Fahrt kurz langsamer laufen statt springen.
    this.time = Math.min(this.duration, this.time + Math.min(dt, 1 / 30));
    this.apply();
  }

  // ───────── Planung der Fahrten ─────────

  private plan(hole: HoleDef): ShotDef[] {
    const g = this.ground;
    const at = (x: number, z: number, up = 0) => new THREE.Vector3(x, g(x, z) + up, z);
    const yaw = (hole.tee.yaw * Math.PI) / 180;
    const fwd = { x: Math.sin(yaw), z: Math.cos(yaw) };
    const tee = at(hole.tee.x, hole.tee.z);
    const flag = at(hole.hole.x, hole.hole.z);
    // Die Bahn: Abschlag, Checkpoints, Fahne.
    const route = [tee, ...hole.checkpoints.map((p) => at(p.x, p.z)), flag];
    const length = polyLength(route);
    const mid = along(route, length * 0.5);
    const shots: ShotDef[] = [];

    // 1. Überblick: hoch hinter dem Abschlag, die ganze Bahn im Bild; die Kamera steigt und rückt langsam vor.
    const back = Math.min(60, 22 + length * 0.12);
    const high = Math.min(70, 26 + length * 0.14);
    shots.push({
      cam: [
        new THREE.Vector3(tee.x - fwd.x * back - fwd.z * 10, tee.y + high * 0.8, tee.z - fwd.z * back + fwd.x * 10),
        new THREE.Vector3(tee.x - fwd.x * (back - 12) - fwd.z * 4, tee.y + high, tee.z - fwd.z * (back - 12) + fwd.x * 4),
      ],
      look: [along(route, length * 0.42).setY(mid.y + 2), along(route, length * 0.5).setY(mid.y + 2)],
      duration: 3.0,
      clearance: 12,
    });

    // 2. Tiefflug über die Mitte der Bahn, seitlich versetzt, Blick voraus.
    {
      const from = length * 0.3;
      const to = length * 0.52;
      const cam: THREE.Vector3[] = [];
      const look: THREE.Vector3[] = [];
      for (let i = 0; i <= 4; i++) {
        const s = from + ((to - from) * i) / 4;
        const p = along(route, s);
        const q = along(route, s + 4);
        const dx = q.x - p.x;
        const dz = q.z - p.z;
        const d = Math.hypot(dx, dz) || 1;
        cam.push(new THREE.Vector3(p.x + (dz / d) * 7, p.y + 10, p.z - (dx / d) * 7));
        look.push(along(route, s + 38).add(new THREE.Vector3(0, 1.5, 0)));
      }
      shots.push({ cam, look, duration: 3.2, clearance: 6 });
    }

    // 3. Höhepunkt: ein Trickschuss-Tor oder eine schwebende Insel – langsam darauf zu.
    const gate = hole.gates?.[0];
    const island = hole.props.find((p) => p.type === 'island');
    const spot = gate ? { x: gate.x, y: gate.y, z: gate.z } : island ? { x: island.x, y: island.y ?? g(island.x, island.z), z: island.z } : null;
    if (spot) {
      const c = new THREE.Vector3(spot.x, Math.max(spot.y, g(spot.x, spot.z)) + 1, spot.z);
      // Von schräg vorn (vom Abschlag aus gesehen) in einem kleinen Bogen heran.
      const view = Math.atan2(c.x - tee.x, c.z - tee.z) + 0.8;
      const orbit = (angle: number, r: number, h: number) => new THREE.Vector3(c.x - Math.sin(angle) * r, c.y + h, c.z - Math.cos(angle) * r);
      shots.push({
        cam: [orbit(view, 30, 8), orbit(view - 0.35, 25, 6), orbit(view - 0.7, 21, 5)],
        look: [c.clone(), c.clone(), c.clone()],
        duration: 2.8,
        clearance: 4,
      });
    }

    // 4. Fahne (und Wahrzeichen, wenn es nah genug steht): langsamer Bogen.
    const focus = flag.clone();
    if (hole.landmark && Math.hypot(hole.landmark.x - flag.x, hole.landmark.z - flag.z) < 70) {
      focus.x = (flag.x + hole.landmark.x) / 2;
      focus.z = (flag.z + hole.landmark.z) / 2;
      focus.y = g(focus.x, focus.z);
    }
    const away = Math.atan2(flag.x - tee.x, flag.z - tee.z);
    const orbit = (angle: number, radius: number, height: number) =>
      new THREE.Vector3(focus.x + Math.sin(angle) * radius, focus.y + height, focus.z + Math.cos(angle) * radius);
    shots.push({
      cam: [orbit(away + 0.5, 44, 17), orbit(away + 1.05, 39, 14), orbit(away + 1.6, 34, 12)],
      look: [focus.clone().setY(focus.y + 4), focus.clone().setY(focus.y + 3), flag.clone().setY(flag.y + 1.5)],
      duration: 3.0,
      clearance: 5,
    });

    // 5. Golfer: von vorn auf sie zu, seitlich herum, hinter ihnen absetzen.
    const front = { x: tee.x + fwd.x * 15, z: tee.z + fwd.z * 15 };
    const side = { x: tee.x + fwd.z * 10 + fwd.x * 3, z: tee.z - fwd.x * 10 + fwd.z * 3 };
    shots.push({
      cam: [
        new THREE.Vector3(front.x, Math.max(tee.y + 6, g(front.x, front.z) + 4), front.z),
        new THREE.Vector3(side.x, Math.max(tee.y + 3.5, g(side.x, side.z) + 2.5), side.z),
        new THREE.Vector3(tee.x - fwd.x * 7.5, tee.y + 3.4, tee.z - fwd.z * 7.5),
      ],
      look: [
        tee.clone().setY(tee.y + 1.2),
        tee.clone().setY(tee.y + 1.1),
        new THREE.Vector3(tee.x + fwd.x * 24, tee.y + 1.5, tee.z + fwd.z * 24),
      ],
      duration: 3.4,
      ease: settle,
      clearance: 2.2,
    });
    return shots;
  }

  /**
   * Eine Fahrt vorberechnen: Weg und Blick gleichmässig abtasten, über Hügel und Wasser heben, für freie Sicht
   * anheben – und die Höhe glätten, damit die Kamera weich steigt statt zu springen.
   */
  private bake(def: ShotDef): Shot {
    const pathCurve = def.cam.length > 1 ? new THREE.CatmullRomCurve3(def.cam, false, 'centripetal') : null;
    const lookCurve = def.look.length > 1 ? new THREE.CatmullRomCurve3(def.look, false, 'centripetal') : null;
    const cam: THREE.Vector3[] = [];
    const look: THREE.Vector3[] = [];
    const clearance = def.clearance ?? 2.5;
    for (let i = 0; i <= SAMPLES; i++) {
      const u = i / SAMPLES;
      const t = pathCurve ? pathCurve.getUtoTmapping(u, 0) : 0;
      cam.push(pathCurve ? pathCurve.getPoint(t) : def.cam[0].clone());
      look.push(lookCurve ? lookCurve.getPoint(t) : def.look[0].clone());
    }
    // Nötige Höhe je Stützpunkt: über dem Boden und mit freier Sicht aufs Ziel.
    const need = cam.map((pos, i) => {
      const target = look[i];
      let y = Math.max(pos.y, this.ground(pos.x, pos.z) + clearance);
      for (let k = 1; k <= 9; k++) {
        const f = k / 10;
        const x = pos.x + (target.x - pos.x) * f;
        const z = pos.z + (target.z - pos.z) * f;
        const lineY = y + (target.y - y) * f;
        const gap = this.ground(x, z) + 1.2 - lineY;
        if (gap > 0) y += Math.min(30, gap / (1 - f));
      }
      return y;
    });
    // Erst den Höchstwert der Nachbarschaft nehmen (früh genug steigen), dann weich glätten.
    const reach = 10;
    const raised = need.map((_, i) => {
      let m = -Infinity;
      for (let k = -reach; k <= reach; k++) m = Math.max(m, need[Math.min(need.length - 1, Math.max(0, i + k))]);
      return m;
    });
    const heights = blur(raised, 12);
    for (let i = 0; i < cam.length; i++) cam[i].y = Math.max(heights[i], need[i]);
    // Auch der Blick wird geglättet (keine Ruck-Schwenks).
    const lx = blur(look.map((p) => p.x), 6);
    const ly = blur(look.map((p) => p.y), 6);
    const lz = blur(look.map((p) => p.z), 6);
    for (let i = 0; i < look.length; i++) look[i].set(lx[i], ly[i], lz[i]);
    return { cam, look, duration: def.duration, ease: def.ease ?? glide };
  }

  // ───────── Abspielen ─────────

  private apply(): void {
    let local = Math.max(0, this.time);
    let shot = this.shots[0];
    for (const s of this.shots) {
      shot = s;
      if (local < s.duration) break;
      local -= s.duration;
    }
    const u = shot.ease(Math.min(1, local / shot.duration)) * SAMPLES;
    const i = Math.min(SAMPLES - 1, Math.floor(u));
    const f = u - i;
    this.camera.position.copy(shot.cam[i]).lerp(shot.cam[i + 1], f);
    this.lookTarget.copy(shot.look[i]).lerp(shot.look[i + 1], f);
    this.camera.lookAt(this.lookTarget);
    this.focus.set(this.lookTarget.x, this.ground(this.lookTarget.x, this.lookTarget.z), this.lookTarget.z);
  }
}
