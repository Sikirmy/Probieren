// Baum-Geometrien (Tanne und Laubbaum) und gemeinsame Materialien. Die Kronen wiegen sich im Wind: ein kleiner
// Zusatz im Vertex-Shader, abhängig von Höhe und Standort des Baums – kein Aufwand auf der CPU.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import { hash2 } from '@krawall/shared';
import type { BiomeTheme, HslRange, TreeKind } from './biome';

export interface TreeShape {
  /** Stamm (braun); fehlt beim Kaktus. */
  trunk: THREE.BufferGeometry | null;
  /** Krone bzw. Körper: pro Baum eingefärbt. */
  crown: THREE.BufferGeometry;
  /** Schneehauben (weiss). */
  cap: THREE.BufferGeometry | null;
  /** Wiegt sich die Krone im Wind? */
  sways: boolean;
}

export interface TreeKit {
  shapes: Record<TreeKind, TreeShape>;
  trunkMaterial: THREE.MeshLambertMaterial;
  crownMaterial: THREE.MeshLambertMaterial;
  stiffMaterial: THREE.MeshLambertMaterial;
  capMaterial: THREE.MeshLambertMaterial;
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

/** Lagen der Tanne: Radius, Höhe, Mitte. */
function pineLayers(): [number, number, number][] {
  return [
    [1.9, 3.2, 3.6],
    [1.45, 2.8, 5.3],
    [0.95, 2.2, 6.8],
  ];
}

/** Einmal gebaut, von Platz und Landschaft gemeinsam benutzt (nie entsorgt). */
export function treeGeometries(): TreeKit {
  if (kit) return kit;
  const pineTrunk = new THREE.CylinderGeometry(0.2, 0.32, 2.6, 6).translate(0, 1.3, 0);
  const pineCrown = mergeGeometries(pineLayers().map(([r, h, y]) => new THREE.ConeGeometry(r, h, 7).translate(0, y, 0)));
  // Haube: ein kleinerer Kegel, dessen Spitze auf der Spitze der Lage sitzt und unten etwas herausschaut.
  const snowCap = mergeGeometries(
    pineLayers().map(([r, h, y]) => new THREE.ConeGeometry(r * 0.68, h * 0.56, 7).translate(0, y + h / 2 - (h * 0.56) / 2 + 0.06, 0)),
  );
  const roundTrunk = new THREE.CylinderGeometry(0.22, 0.36, 3.2, 6).translate(0, 1.6, 0);
  const roundCrown = mergeGeometries([
    new THREE.IcosahedronGeometry(1.9, 0).translate(0, 4.4, 0),
    new THREE.IcosahedronGeometry(1.3, 0).translate(1.1, 3.8, 0.5),
    new THREE.IcosahedronGeometry(1.25, 0).translate(-1.0, 4.0, -0.6),
    new THREE.IcosahedronGeometry(1.1, 0).translate(0.2, 5.6, -0.3),
  ]);

  // Kaktus: Säule mit zwei Armen (abgerundete Enden).
  const column = (r: number, h: number) =>
    mergeGeometries([
      new THREE.CylinderGeometry(r, r, h, 8).translate(0, h / 2, 0),
      new THREE.SphereGeometry(r, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, h, 0),
    ]);
  const arm = (side: number, y: number, out: number, up: number) =>
    mergeGeometries([
      new THREE.CylinderGeometry(0.24, 0.24, out, 7).rotateZ(Math.PI / 2).translate((side * out) / 2, y, 0),
      column(0.24, up).translate(side * out, y, 0),
    ]);
  const cactusBody = mergeGeometries([column(0.42, 3.6), arm(1, 1.5, 0.95, 1.3), arm(-1, 2.2, 0.8, 1.0)]);

  // Palme: leicht gebogener Stamm aus Segmenten, oben ein Schopf hängender Wedel.
  const segments: THREE.BufferGeometry[] = [];
  const bend = (y: number) => 0.06 * y * y * 0.18;
  for (let i = 0; i < 5; i++) {
    const y0 = i * 1.1;
    const seg = new THREE.CylinderGeometry(0.2 - i * 0.015, 0.26 - i * 0.015, 1.15, 6);
    seg.rotateZ(-Math.atan(0.06 * 0.36 * (y0 + 0.55)));
    seg.translate(bend(y0 + 0.55), y0 + 0.55, 0);
    segments.push(seg);
  }
  const palmTrunk = mergeGeometries(segments);
  const top = new THREE.Vector3(bend(5.5), 5.5, 0);
  const fronds: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const frond = new THREE.ConeGeometry(0.42, 3.2, 4);
    frond.scale(1, 1, 0.25);
    frond.translate(0, 1.6, 0); // Ansatz im Ursprung
    frond.rotateZ(-Math.PI / 2 - 0.3 + (i % 2) * 0.4); // nach aussen, leicht hängend
    frond.rotateY((i / 7) * Math.PI * 2 + 0.3);
    frond.translate(top.x, top.y, top.z);
    fronds.push(frond);
  }
  fronds.push(new THREE.IcosahedronGeometry(0.38, 0).translate(top.x, top.y - 0.15, top.z));
  const palmCrown = mergeGeometries(fronds.map((g) => (g.index ? g.toNonIndexed() : g)));

  kit = {
    shapes: {
      pine: { trunk: pineTrunk, crown: pineCrown, cap: null, sways: true },
      snowpine: { trunk: pineTrunk, crown: pineCrown, cap: snowCap, sways: true },
      round: { trunk: roundTrunk, crown: roundCrown, cap: null, sways: true },
      cactus: { trunk: null, crown: cactusBody, cap: null, sways: false },
      palm: { trunk: palmTrunk, crown: palmCrown, cap: null, sways: true },
    },
    trunkMaterial: new THREE.MeshLambertMaterial({ color: 0x7a4a26, flatShading: true }),
    crownMaterial: swayMaterial(new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), 0.035),
    stiffMaterial: new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }),
    capMaterial: swayMaterial(new THREE.MeshLambertMaterial({ color: 0xf6fbff, flatShading: true }), 0.035),
  };
  return kit;
}

export interface TreeSpot {
  x: number;
  y: number;
  z: number;
  /** Grösse */
  s: number;
  /** Drehung (rad) */
  r: number;
}

const tint = new THREE.Color();
function hsl(range: HslRange, a: number, b: number): THREE.Color {
  return tint.setHSL(range[0] + (range[1] - range[0]) * a, range[2], range[3] + (range[4] - range[3]) * b);
}

/**
 * Pflanzt Bäume der zwei Arten des Bioms (instanziert, mit gemeinsamen Geometrien). Welche Art ein Baum
 * bekommt, hängt nur von seinem Standort ab.
 */
export function plantTrees(spots: readonly TreeSpot[], theme: BiomeTheme, sink: number): THREE.InstancedMesh[] {
  const k = treeGeometries();
  const out: THREE.InstancedMesh[] = [];
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  for (const index of [0, 1] as const) {
    const list = spots.filter((s) => (hash2(Math.round(s.x * 10), Math.round(s.z * 10), 31) < theme.trees.mix ? 0 : 1) === index);
    if (list.length === 0) continue;
    const shape = k.shapes[theme.trees.kinds[index]];
    const crowns = new THREE.InstancedMesh(shape.crown, shape.sways ? k.crownMaterial : k.stiffMaterial, list.length);
    const trunks = shape.trunk ? new THREE.InstancedMesh(shape.trunk, k.trunkMaterial, list.length) : null;
    const caps = shape.cap ? new THREE.InstancedMesh(shape.cap, k.capMaterial, list.length) : null;
    list.forEach((s, i) => {
      quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.r);
      matrix.compose(pos.set(s.x, s.y - sink, s.z), quat, scale.set(s.s, s.s, s.s));
      crowns.setMatrixAt(i, matrix);
      trunks?.setMatrixAt(i, matrix);
      caps?.setMatrixAt(i, matrix);
      crowns.setColorAt(i, hsl(theme.trees.crowns[index], hash2(i, 2, 5), hash2(i, 9, 1)));
    });
    for (const mesh of [trunks, crowns, caps]) {
      if (!mesh) continue;
      mesh.castShadow = true;
      mesh.userData.shared = true;
      out.push(mesh);
    }
  }
  return out;
}
