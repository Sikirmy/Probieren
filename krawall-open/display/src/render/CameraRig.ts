// Third-Person-Kamera eines Spielers. Die Zielrichtung des Spielers ist die Kamerarichtung.

import * as THREE from 'three';
import { damp, lerp } from '@krawall/shared';
import type { Terrain } from '@krawall/shared';

export interface CameraTarget {
  x: number;
  y: number;
  z: number;
  aimYaw: number;
  /** Ball in Reichweite: Die Kamera schaut über den Ball entlang der Ziellinie, etwas höher und weiter weg. */
  shotMode: boolean;
  ballX: number;
  ballY: number;
  ballZ: number;
  /** Grösse des Golfers (XXL-Brezel), Fahrt im Cart, Fernrohr-Zoom (1 = aus). */
  scale?: number;
  cart?: boolean;
  zoom?: number;
  /** Ausgeknockt im Flug: Kamera zieht zurück, damit man den Flug sieht. */
  flying?: boolean;
}

export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.2, 1400);
  private readonly focus = new THREE.Vector3();
  private distance = 7.5;
  private height = 3.3;
  private initialized = false;
  private orbitAngle: number | null = null;

  constructor(
    private readonly terrain: Terrain,
    private readonly waterLevel: number | null,
  ) {}

  /** Kamera ohne Nachziehen an die Zielposition setzen (Lochstart, Respawn). */
  snap(): void {
    this.initialized = false;
  }

  /**
   * Zuschauer-Kamera für eingelochte Spieler: kreist langsam um einen Punkt (das Loch).
   * Der Übergang aus der Verfolger-Kamera ist weich, weil die Position nachgezogen wird.
   */
  updateOrbit(dt: number, cx: number, cy: number, cz: number): void {
    const cam = this.camera;
    if (this.orbitAngle === null) this.orbitAngle = Math.atan2(cam.position.x - cx, cam.position.z - cz);
    this.orbitAngle += dt * 0.22;
    const k = damp(1.8, dt);
    this.focus.x = lerp(this.focus.x, cx, k);
    this.focus.y = lerp(this.focus.y, cy, k);
    this.focus.z = lerp(this.focus.z, cz, k);
    const tx = cx + Math.sin(this.orbitAngle) * 15;
    const tz = cz + Math.cos(this.orbitAngle) * 15;
    cam.position.x = lerp(cam.position.x, tx, k);
    cam.position.z = lerp(cam.position.z, tz, k);
    let ty = cy + 7.5;
    let minY = this.terrain.heightAt(cam.position.x, cam.position.z) + 1.5;
    if (this.waterLevel !== null) minY = Math.max(minY, this.waterLevel + 1);
    if (ty < minY) ty = minY;
    cam.position.y = lerp(cam.position.y, ty, k);
    cam.lookAt(this.focus.x, this.focus.y + 0.8, this.focus.z);
  }

  update(dt: number, target: CameraTarget): void {
    const tx = target.shotMode ? target.ballX : target.x;
    const ty = target.shotMode ? target.ballY : target.y;
    const tz = target.shotMode ? target.ballZ : target.z;
    if (!this.initialized) {
      this.focus.set(tx, ty, tz);
      this.initialized = true;
    }
    // Waagrecht straff folgen, senkrecht weicher (Sprünge reissen die Kamera nicht mit) – ausser im Knockout-Flug.
    const kh = damp(14, dt);
    this.focus.x = lerp(this.focus.x, tx, kh);
    this.focus.z = lerp(this.focus.z, tz, kh);
    this.focus.y = lerp(this.focus.y, ty, damp(target.flying ? 10 : 6, dt));
    const kz = damp(4, dt);
    // Riese: Kamera weiter weg und höher. Cart: etwas weiter zurück. Fernrohr: über die Schulter, enges Bild.
    const scale = target.scale ?? 1;
    const zoom = target.zoom ?? 1;
    const back = (target.flying ? 12 : target.shotMode ? 9 : target.cart ? 10 : 7.5) * (0.6 + 0.4 * scale);
    const up = (target.flying ? 5.5 : target.shotMode ? 4.3 : target.cart ? 4 : 3.3) * (0.5 + 0.5 * scale);
    this.distance = lerp(this.distance, zoom > 1 ? 2.2 : back, kz);
    this.height = lerp(this.height, zoom > 1 ? 2.3 * scale : up, kz);
    const fov = 58 / zoom;
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov = lerp(this.camera.fov, fov, damp(8, dt));
      this.camera.updateProjectionMatrix();
    }

    const sin = Math.sin(target.aimYaw);
    const cos = Math.cos(target.aimYaw);
    const cam = this.camera;
    cam.position.set(this.focus.x - sin * this.distance, this.focus.y + this.height, this.focus.z - cos * this.distance);
    // Nicht in Hügel oder unter Wasser eintauchen.
    let minY = this.terrain.heightAt(cam.position.x, cam.position.z) + 0.9;
    if (this.waterLevel !== null) minY = Math.max(minY, this.waterLevel + 0.7);
    if (cam.position.y < minY) cam.position.y = minY;
    const look = zoom > 1 ? 60 : 5;
    cam.lookAt(this.focus.x + sin * look, this.focus.y + 1.3 * scale, this.focus.z + cos * look);
  }
}
