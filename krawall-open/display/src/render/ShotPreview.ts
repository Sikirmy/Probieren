// Ziel-Vorschau: gepunktete Flugbahn (erster Teil der Kurve, ohne Wind).

import * as THREE from 'three';
import type { Vec3 } from '@krawall/shared';
import type { PlayerSim } from '../sim/PlayerSim';
import { previewPoints, shotVelocity } from '../sim/shot';
import type { SimWorld } from '../sim/SimWorld';

const DOTS = 14;

export class ShotPreview {
  readonly mesh: THREE.InstancedMesh;
  private readonly points: Vec3[] = [];
  private wanted = false;
  private readonly matrix = new THREE.Matrix4();

  constructor(colorHex: string) {
    this.mesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 8, 6),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(colorHex).lerp(new THREE.Color(0xffffff), 0.55), fog: false }),
      DOTS,
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 5;
  }

  update(sim: SimWorld, player: PlayerSim): void {
    const visible = player.inShotRange && player.mode === 'normal';
    this.wanted = visible;
    this.mesh.visible = visible;
    if (!visible) return;

    // Ohne Ladung zeigt die Vorschau den Schlag mit 100 %, beim Aufladen die aktuelle Kraft.
    const power = player.charge === null ? 1 : Math.min(player.charge, 1);
    const ball = player.ball;
    const velocity = shotVelocity(sim.bal, player.angleIndex, power, player.aimYaw);
    previewPoints(sim.bal, ball.pos, velocity, ball.surface ?? 'fairway', DOTS, this.points);
    for (let i = 0; i < DOTS; i++) {
      const p = this.points[i];
      const size = 0.07 + 0.09 * (i / DOTS);
      this.matrix.makeScale(size, size, size).setPosition(p.x, p.y, p.z);
      this.mesh.setMatrixAt(i, this.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Vor dem Zeichnen einer Kachel: Die Flugbahn sieht nur der Spieler, der zielt. */
  show(own: boolean): void {
    this.mesh.visible = own && this.wanted;
  }
}
