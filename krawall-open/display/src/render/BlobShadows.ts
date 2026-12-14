// Schatten-Kleckse: dunkle Scheiben unter Golfern und Bällen. Sie ersetzen die echte Schattenkarte,
// sobald mehr als zwei Kacheln gezeichnet werden (oder Schatten ausgeschaltet sind) – fast gratis.

import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

export class BlobShadows {
  readonly mesh: THREE.InstancedMesh;
  private readonly matrix = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly normal = new THREE.Vector3();
  private readonly pos = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private count = 0;

  constructor(private readonly capacity: number) {
    this.mesh = new THREE.InstancedMesh(
      new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      capacity,
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.count = 0;
  }

  begin(): void {
    this.count = 0;
  }

  /** Klecks auf den Boden legen: Mittelpunkt, Radius und Bodennormale. */
  add(x: number, y: number, z: number, radius: number, normal: { x: number; y: number; z: number }): void {
    if (this.count >= this.capacity) return;
    this.normal.set(normal.x, normal.y, normal.z).normalize();
    this.quat.setFromUnitVectors(UP, this.normal);
    this.pos.set(x, y, z).addScaledVector(this.normal, 0.04);
    this.scale.set(radius, 1, radius);
    this.matrix.compose(this.pos, this.quat, this.scale);
    this.mesh.setMatrixAt(this.count++, this.matrix);
  }

  end(): void {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
