// Übersichtskamera (Lobby-Option): eine gemeinsame Kamera, die alle aktiven Spieler, ihre Bälle und das
// Loch einrahmt. Sie schaut in Spielrichtung (vom Abschlag zum Loch) schräg von oben und zoomt weich mit.

import * as THREE from 'three';
import { damp } from '@krawall/shared';

const FOV = 50;
/** Blickwinkel nach unten (rad). */
const PITCH = 0.95;
const MIN_DISTANCE = 26;
/** Rand um die eingerahmten Punkte (m). */
const MARGIN = 9;

export class OverviewCamera {
  readonly camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.5, 1200);
  readonly focus = new THREE.Vector3();
  private readonly center = new THREE.Vector3();
  private distance = 60;
  private yaw: number;
  private first = true;

  constructor(tee: { x: number; z: number }, hole: { x: number; z: number }) {
    // Blick vom Abschlag Richtung Loch.
    this.yaw = Math.atan2(hole.x - tee.x, hole.z - tee.z);
  }

  /** Punkte, die ins Bild sollen (Spieler, Bälle, Loch). `aspect` = Breite / Höhe des Bildes. */
  update(dt: number, points: readonly { x: number; y: number; z: number }[], aspect: number): void {
    if (points.length === 0) return;
    // Mittelpunkt und Ausdehnung in der Ebene (in Blickrichtung gedreht: seitlich und in die Tiefe).
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    let minS = Infinity;
    let maxS = -Infinity;
    let minF = Infinity;
    let maxF = -Infinity;
    let sumY = 0;
    for (const p of points) {
      const side = p.x * cos - p.z * sin;
      const fwd = p.x * sin + p.z * cos;
      minS = Math.min(minS, side);
      maxS = Math.max(maxS, side);
      minF = Math.min(minF, fwd);
      maxF = Math.max(maxF, fwd);
      sumY += p.y;
    }
    const midS = (minS + maxS) / 2;
    const midF = (minF + maxF) / 2;
    const target = new THREE.Vector3(midS * cos + midF * sin, sumY / points.length, -midS * sin + midF * cos);
    // Benötigte Distanz exakt pro Punkt: Im Kamerasystem (Basis rechts/oben/vorwärts) muss jeder Punkt
    // samt Rand innerhalb des Sichtkegels liegen. Unten etwas mehr Luft für die Spielerleiste.
    const tanV = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const tanH = tanV * aspect;
    const sp = Math.sin(PITCH);
    const cp = Math.cos(PITCH);
    let wanted = MIN_DISTANCE;
    for (const p of points) {
      const ox = p.x - target.x;
      const oy = p.y - target.y;
      const oz = p.z - target.z;
      const right = ox * cos - oz * sin;
      const ahead = (ox * sin + oz * cos) * cp - oy * sp;
      const up = (ox * sin + oz * cos) * sp + oy * cp;
      const needX = (Math.abs(right) + MARGIN) / (tanH * 0.9) - ahead;
      const needY = (Math.abs(up) + MARGIN) / (tanV * (up < 0 ? 0.72 : 0.85)) - ahead;
      wanted = Math.max(wanted, needX, needY);
    }

    const k = this.first ? 1 : damp(2.2, dt);
    this.first = false;
    this.center.lerp(target, k);
    this.distance += (wanted - this.distance) * k;

    const back = Math.cos(PITCH) * this.distance;
    this.camera.position.set(this.center.x - Math.sin(this.yaw) * back, this.center.y + Math.sin(PITCH) * this.distance, this.center.z - Math.cos(this.yaw) * back);
    this.camera.lookAt(this.center);
    this.focus.copy(this.center);
  }
}
