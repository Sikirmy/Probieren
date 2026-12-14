import * as THREE from 'three';

/** Gibt Geometrien, Materialien und deren Texturen eines Teilbaums frei (z. B. beim Neustart eines Lochs). */
export function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.LineSegments) {
      obj.geometry.dispose();
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      materials.forEach((m: THREE.Material) => {
        (m as THREE.MeshLambertMaterial).map?.dispose();
        m.dispose();
      });
    }
  });
}
