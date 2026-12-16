// Kurs-Vorschau vor dem Abschlag: eine Kamerafahrt über das Loch.
// Erst ein Rundblick über Fahne und Wahrzeichen, dann im Tiefflug die Bahn entlang (über die Checkpoints)
// zurück zum Abschlag, in einem Bogen um die Golfer herum und hinter ihnen in Spielposition.
// Rein grafisch: Die Simulation steht still, bis die Fahrt vorbei ist oder übersprungen wird.

import * as THREE from 'three';
import type { HoleDef } from '@krawall/shared';

/** Höhe des Geländes (und des Wassers) an einer Stelle. */
export type GroundAt = (x: number, z: number) => number;

const smooth = (t: number) => t * t * (3 - 2 * t);

export class CourseFlyover {
  readonly camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.5, 2000);
  /** Die Golfer haben der Kamera schon zugewinkt. */
  waved = false;
  /** Gesamtdauer in Sekunden. */
  readonly duration: number;
  private time = 0;
  private readonly path: THREE.CatmullRomCurve3;
  private readonly look: THREE.CatmullRomCurve3;
  private readonly lookTarget = new THREE.Vector3();
  private readonly ground: GroundAt;

  constructor(hole: HoleDef, ground: GroundAt, duration = 8.5) {
    this.duration = duration;
    this.ground = ground;
    const yaw = (hole.tee.yaw * Math.PI) / 180;
    const fwd = { x: Math.sin(yaw), z: Math.cos(yaw) };
    const tee = new THREE.Vector3(hole.tee.x, ground(hole.tee.x, hole.tee.z), hole.tee.z);
    const flag = new THREE.Vector3(hole.hole.x, ground(hole.hole.x, hole.hole.z), hole.hole.z);
    // Mittelpunkt des Rundblicks: zwischen Fahne und Wahrzeichen, wenn es nah genug steht.
    const focus = flag.clone();
    if (hole.landmark && Math.hypot(hole.landmark.x - flag.x, hole.landmark.z - flag.z) < 70) {
      focus.x = (flag.x + hole.landmark.x) / 2;
      focus.z = (flag.z + hole.landmark.z) / 2;
      focus.y = ground(focus.x, focus.z);
    }
    // Der Rundblick beginnt hinter der Fahne (vom Abschlag aus gesehen) und schwenkt seitlich herum.
    const away = Math.atan2(flag.x - tee.x, flag.z - tee.z);
    const orbit = (angle: number, radius: number, height: number) =>
      new THREE.Vector3(focus.x + Math.sin(angle) * radius, focus.y + height, focus.z + Math.cos(angle) * radius);

    const cam: THREE.Vector3[] = [orbit(away + 0.4, 50, 19), orbit(away + 1.4, 42, 15), orbit(away + 2.4, 36, 12)];
    const look: THREE.Vector3[] = [focus.clone().setY(focus.y + 5), focus.clone().setY(focus.y + 3), flag.clone().setY(flag.y + 1.5)];
    // Tiefflug: von der Fahne über die Checkpoints zurück zum Abschlag, Blick voraus.
    const route = [...hole.checkpoints].reverse().map((p) => new THREE.Vector3(p.x, ground(p.x, p.z), p.z));
    const stops = [flag, ...route, tee];
    for (let i = 1; i < stops.length - 1; i++) {
      const p = stops[i];
      cam.push(new THREE.Vector3(p.x, p.y + 12, p.z));
      const next = stops[i + 1];
      look.push(new THREE.Vector3(next.x, next.y + 1, next.z));
    }
    // Anflug von vorn auf die Golfer, seitlich um sie herum, hinter ihnen absetzen.
    const front = { x: tee.x + fwd.x * 16, z: tee.z + fwd.z * 16 };
    cam.push(new THREE.Vector3(front.x, Math.max(tee.y + 7, ground(front.x, front.z) + 5), front.z));
    look.push(tee.clone().setY(tee.y + 1.2));
    // Seitlich um die Golfer herum (Blick auf sie), dann hinter sie.
    const side = { x: tee.x + fwd.z * 11 + fwd.x * 2, z: tee.z - fwd.x * 11 + fwd.z * 2 };
    cam.push(new THREE.Vector3(side.x, Math.max(tee.y + 3.5, ground(side.x, side.z) + 2.5), side.z));
    look.push(tee.clone().setY(tee.y + 1.1));
    cam.push(new THREE.Vector3(tee.x - fwd.x * 7.5, tee.y + 3.4, tee.z - fwd.z * 7.5));
    look.push(new THREE.Vector3(tee.x + fwd.x * 24, tee.y + 1.5, tee.z + fwd.z * 24));

    this.path = new THREE.CatmullRomCurve3(cam, false, 'centripetal');
    this.look = new THREE.CatmullRomCurve3(look, false, 'centripetal');
    this.apply(0);
  }

  /** 0..1 */
  get progress(): number {
    return Math.min(1, this.time / this.duration);
  }

  get done(): boolean {
    return this.time >= this.duration;
  }

  update(dt: number): void {
    this.time = Math.min(this.duration, this.time + dt);
    this.apply(this.progress);
  }

  private apply(t: number): void {
    // Sanft anfahren, sanft absetzen; der Weg wird gleichmässig schnell abgeflogen.
    // Die Kamera fliegt gleichmässig schnell (Bogenlänge); der Blick gehört zum selben Stützpunkt wie die Kamera.
    const k = this.path.getUtoTmapping(smooth(t), 0);
    const pos = this.path.getPoint(k);
    // Nie durch Hügel oder ins Wasser.
    const floor = this.ground(pos.x, pos.z) + 2.5;
    if (pos.y < floor) pos.y = floor;
    this.look.getPoint(k, this.lookTarget);
    // Freie Sicht: Liegt eine Kuppe zwischen Kamera und Ziel, steigt die Kamera so weit, dass die Linie darüber geht.
    let lift = 0;
    const target = this.lookTarget;
    for (let k = 1; k <= 7; k++) {
      const f = k / 8;
      const x = pos.x + (target.x - pos.x) * f;
      const z = pos.z + (target.z - pos.z) * f;
      const y = pos.y + (target.y - pos.y) * f;
      const need = this.ground(x, z) + 1.2 - y;
      if (need > 0) lift = Math.max(lift, need / (1 - f));
    }
    pos.y += Math.min(lift, 30);
    this.camera.position.copy(pos);
    this.camera.lookAt(target);
  }
}
