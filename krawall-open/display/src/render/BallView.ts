// Ball in Spielerfarbe plus schwebender Marker, damit man den eigenen Ball auch aus der Ferne findet.

import * as THREE from 'three';
import { clamp } from '@krawall/shared';
import type { BallSim } from '../sim/BallSim';

export class BallView {
  readonly root = new THREE.Group();
  private readonly mesh: THREE.Mesh;
  private readonly marker: THREE.Mesh;
  private time = 0;
  private sink = 0;
  private markerWanted = false;

  constructor(
    colorHex: string,
    private readonly radius: number,
  ) {
    const color = new THREE.Color(colorHex);
    this.mesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(radius, 3),
      new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.25 }),
    );
    this.mesh.castShadow = true;
    // Weisser Streifen macht das Rollen sichtbar.
    const stripe = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 0.97, radius * 0.15, 6, 20),
      new THREE.MeshLambertMaterial({ color: 0xffffff }),
    );
    this.mesh.add(stripe);
    // Dunkler Umriss: hebt den Ball vom Gras ab.
    this.mesh.add(new THREE.Mesh(new THREE.IcosahedronGeometry(radius * 1.12, 2), new THREE.MeshBasicMaterial({ color: 0x1b1f2a, side: THREE.BackSide })));

    this.marker = new THREE.Mesh(
      new THREE.ConeGeometry(0.3, 0.7, 4).rotateX(Math.PI),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthTest: false, fog: false }),
    );
    this.marker.renderOrder = 10;
    this.root.add(this.mesh, this.marker);
  }

  update(dt: number, ball: BallSim, x: number, y: number, z: number, cameraPos: { x: number; y: number; z: number }, nearOwner: boolean): void {
    this.time += dt;
    const hidden = ball.phase === 'respawning';
    this.root.visible = !hidden;
    if (hidden) return;

    // Eingelocht: Ball sinkt in den Becher.
    this.sink = ball.phase === 'holed' ? Math.min(this.sink + dt * 1.5, 1) : 0;
    this.mesh.position.set(x, y - this.sink * this.radius * 1.5, z);
    this.mesh.quaternion.set(ball.rot.x, ball.rot.y, ball.rot.z, ball.rot.w);

    // Steht der Besitzer am Ball, braucht es keinen Wegweiser.
    this.markerWanted = ball.phase !== 'holed' && !nearOwner;
    this.marker.visible = this.markerWanted;
    if (this.markerWanted) {
      // Mit der Entfernung wachsen, damit der Marker am Bildschirm etwa gleich gross bleibt.
      const dist = Math.hypot(cameraPos.x - x, cameraPos.y - y, cameraPos.z - z);
      const scale = clamp(dist / 13, 1, 12);
      this.marker.scale.setScalar(scale);
      this.marker.position.set(x, y + this.radius + 0.55 * scale + Math.sin(this.time * 4) * 0.12 * scale, z);
      this.marker.rotation.y = this.time * 2;
    }
  }

  /** Vor dem Zeichnen einer Kachel: Den Wegweiser sieht nur der Besitzer des Balls. */
  showMarker(own: boolean): void {
    this.marker.visible = own && this.markerWanted && this.root.visible;
  }
}
