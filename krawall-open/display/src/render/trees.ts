// Baum-Geometrien (Tanne und Laubbaum) und gemeinsame Materialien. Die Kronen wiegen sich im Wind: ein kleiner
// Zusatz im Vertex-Shader, abhängig von Höhe und Standort des Baums – kein Aufwand auf der CPU.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface TreeShape {
  trunk: THREE.BufferGeometry;
  crown: THREE.BufferGeometry;
}

export interface TreeKit {
  pine: TreeShape;
  round: TreeShape;
  trunkMaterial: THREE.MeshLambertMaterial;
  crownMaterial: THREE.MeshLambertMaterial;
}

/** Gemeinsame Zeit für das Wiegen aller Pflanzen (Sekunden). */
export const windUniforms = { uTime: { value: 0 }, uWind: { value: new THREE.Vector2(0.6, 0.3) } };

/** Material mit Wind-Wiegen: `sway` = wie stark (m pro m Höhe). */
export function swayMaterial(material: THREE.MeshLambertMaterial, sway: number): THREE.MeshLambertMaterial {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniforms.uTime;
    shader.uniforms.uWind = windUniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec2 uWind;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec3 origin = vec3(0.0);
          #ifdef USE_INSTANCING
            origin = instanceMatrix[3].xyz;
          #endif
          float phase = origin.x * 0.21 + origin.z * 0.17;
          float bend = max(transformed.y - 1.0, 0.0) * ${sway.toFixed(4)};
          float w = sin(uTime * 1.7 + phase) * 0.7 + sin(uTime * 2.9 + phase * 1.7) * 0.3;
          transformed.xz += (uWind * 0.6 + vec2(0.35, 0.2)) * w * bend;
        }`,
      );
  };
  material.customProgramCacheKey = () => `sway${sway}`;
  return material;
}

let kit: TreeKit | null = null;

/** Einmal gebaut, von Platz und Landschaft gemeinsam benutzt (nie entsorgt). */
export function treeGeometries(): TreeKit {
  if (kit) return kit;
  const pineTrunk = new THREE.CylinderGeometry(0.2, 0.32, 2.6, 6).translate(0, 1.3, 0);
  const pineCrown = mergeGeometries([
    new THREE.ConeGeometry(1.9, 3.2, 7).translate(0, 3.6, 0),
    new THREE.ConeGeometry(1.45, 2.8, 7).translate(0, 5.3, 0),
    new THREE.ConeGeometry(0.95, 2.2, 7).translate(0, 6.8, 0),
  ]);
  const roundTrunk = new THREE.CylinderGeometry(0.22, 0.36, 3.2, 6).translate(0, 1.6, 0);
  const roundCrown = mergeGeometries([
    new THREE.IcosahedronGeometry(1.9, 0).translate(0, 4.4, 0),
    new THREE.IcosahedronGeometry(1.3, 0).translate(1.1, 3.8, 0.5),
    new THREE.IcosahedronGeometry(1.25, 0).translate(-1.0, 4.0, -0.6),
    new THREE.IcosahedronGeometry(1.1, 0).translate(0.2, 5.6, -0.3),
  ]);
  kit = {
    pine: { trunk: pineTrunk, crown: pineCrown },
    round: { trunk: roundTrunk, crown: roundCrown },
    trunkMaterial: new THREE.MeshLambertMaterial({ color: 0x7a4a26, flatShading: true }),
    crownMaterial: swayMaterial(new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), 0.035),
  };
  return kit;
}
