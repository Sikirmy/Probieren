// Debug: zeichnet alle Rapier-Kollider als Linien (Taste N).

import * as THREE from 'three';
import type { SimWorld } from '../sim/SimWorld';

export class PhysicsWireframe {
  readonly lines: THREE.LineSegments;

  constructor() {
    this.lines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.6, fog: false }),
    );
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 20;
    this.lines.visible = false;
  }

  update(sim: SimWorld): void {
    if (!this.lines.visible) return;
    const { vertices, colors } = sim.world.debugRender();
    const geometry = this.lines.geometry;
    geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  }
}
